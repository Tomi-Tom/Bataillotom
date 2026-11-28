import { randomUUID } from 'node:crypto';
import type { GameSocket as Socket } from './io.js';
import {
  applyAction,
  chooseAction,
  createGame,
  viewFor,
  sanitizeOptions,
  createSeededRng,
  detectTriggers,
  displayHold,
  primaryTrigger,
  tapWindowMs,
  TAP_WINDOW_MAX_MS,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  RECONNECT_GRACE_MS,
  TAP_ARBITRATION_MS,
  type BotLevel,
  type Deadline,
  type GameState,
  type GameStep,
  type GameView,
  type GameEvent,
  type RoomOptions,
  type Rng,
  type SeatInfo,
  IllegalActionError,
  POSE_MS,
  TAP_DEFAULT_RTT_MS,
  TAP_DISPLAY_SLACK_MS,
  TAP_MAX_OVERHEAD_MS,
  TAP_MIN_REACTION_MS,
  rankOf,
  NATURAL_RANK_ORDER,
  type SlapAckResult,
  type SlapPayload,
  type TapOutcome,
  type TapVerdict,
  type VerdictTap,
} from '@bataillotom/engine';
import {
  TURN_TIMEOUT_MS,
  TEMPO_MIN_MS,
  TAP_WINDOW_MS,
  DEFI_TIMEOUT_MS,
  botFalseTaps,
  botPath,
  botPoseMs,
  botReactionMs,
  botSpots,
} from './timing.js';

/** Noms de baptême des robots serveur. */
const BOT_NAMES = ['Cyrnos', 'Bastia', 'Sartène', 'Corte', 'Calvi', 'Bonifacio', 'Aleria'];

/**
 * Minuterie qui ne maintient pas le processus en vie à elle seule.
 *
 * Une table oubliée avec une minuterie armée empêcherait Node de rendre la
 * main ; `unref` fait qu'un serveur sans joueur peut s'arrêter.
 */
function later(run: () => void, delay: number): NodeJS.Timeout {
  const timer = setTimeout(run, Math.max(0, delay));
  timer.unref?.();
  return timer;
}

/** Nettoie un pseudo venu du réseau. Un nom vide retombe sur le siège. */
export function sanitizeName(raw: unknown, seat: number): string {
  const text = typeof raw === 'string' ? raw : '';
  // Les caractères de contrôle casseraient l'affichage et les lecteurs d'écran.
  const clean = text
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return clean.length > 0 ? clean : `Joueur ${String(seat + 1)}`;
}

/** Accusé de réception d'un tap. Peut être retenu le temps de l'arbitrage. */
export type SlapAck = (res: SlapAckResult | { ok: true } | { ok: false; error: string }) => void;

/**
 * Siège d'une table.
 *
 * Un siège survit à la socket qui l'occupe : c'est toute la différence entre
 * un rechargement de page et un abandon. `socketId` à `null` veut dire
 * « absent », pas « libre » — une place libre, c'est `null` dans `Room.seats`.
 */
export interface RoomSeat {
  socketId: string | null;
  /** Secret de reprise. Ne sort jamais vers un autre joueur. */
  token: string;
  name: string;
  ready: boolean;
  /** Robot installé volontairement au salon. */
  isBot: boolean;
  /** Robot qui joue à la place d'un humain absent ou parti. */
  standIn: boolean;
  level: BotLevel;
  disconnectedUntil: number | null;
  graceTimer: NodeJS.Timeout | null;
  botTimer: NodeJS.Timeout | null;
  /** Dernière pose de CE joueur : le tempo R29 est par joueur, pas par table. */
  lastPoseAt: number;
  /** Dernier tap de CE joueur hors fenêtre : le tempo R29/R38 s'étend au tap. */
  lastTapAt: number;
  /** Aller-retour déclaré par le client (`clock:sync`), ou null. */
  rttMs: number | null;
  /** Second geste programmé d'un robot : sa claque, ou son faux tap. */
  tapTimer: NodeJS.Timeout | null;
  /** Dernière claque perdue par ce robot : il en pose un peu plus lentement. */
  lostAt: number;
}

/** Ce que le tappeur dit de son geste (voir `SlapPayload`). */
export interface TapTiming {
  /** Heure du doigt, horloge serveur. */
  at?: number;
  /** Heure où la carte est devenue lisible, horloge serveur. */
  vu?: number;
  /** Aller-retour du tappeur, s'il est connu mieux que par son siège. */
  rttMs?: number;
}

/** Tap en attente d'arbitrage. */
interface PendingTap {
  seat: number;
  receivedAt: number;
  /** Réaction compensée : c'est elle qui classe (R33). */
  score: number;
  /** Départage des égalités, tiré au sort (imprévisible : un départage
   *  déterministe se laisserait exploiter). */
  tiebreak: number;
  ack?: SlapAck;
}

/**
 * Room = un code, huit sièges, un état moteur, des minuteries et l'arbitrage
 * du tap. Le `RoomManager` est l'autorité : il reçoit les actions, horodate
 * les taps, calcule les écarts et délègue au moteur pur.
 *
 * Les callbacks de minuterie ne capturent PAS le manager : ils passent par
 * `Room.manager`. Une room appartient toujours à un seul manager, et un
 * manager ne tourne que dans un seul processus — cette réf est donc sûre.
 */
export class Room {
  readonly code: string;
  seats: (RoomSeat | null)[] = new Array<RoomSeat | null>(MAX_PLAYERS).fill(null);
  state: GameState | null = null;
  /**
   * Hasard des robots et des égalités, tiré de la graine de la partie : une même
   * partie rejouée donne les mêmes gestes (déterminisme), deux parties diffèrent.
   */
  hasard: () => number = Math.random;
  options: RoomOptions = sanitizeOptions(undefined);

  /** Ouverture de la fenêtre de tap courante, horloge serveur. */
  tapWindowOpenAt: number | null = null;
  tapDeadline: number | null = null;
  /** Durée pleine de la fenêtre courante : elle dépend du déclencheur. */
  tapWindowDurationMs: number = TAP_WINDOW_MS;
  pendingTaps: PendingTap[] = [];
  arbitrationTimer: NodeJS.Timeout | null = null;
  /** Heure prévue de l'arbitrage en cours. */
  arbitrationAt: number | null = null;
  tapWindowTimer: NodeJS.Timeout | null = null;
  /** Horodatage du tap gagnant de la dernière fenêtre résolue (écarts R19). */
  lastResolvedAt: number | null = null;

  turnTimer: NodeJS.Timeout | null = null;
  turnDeadline: number | null = null;
  /** Siège pour lequel la minuterie de tour est armée. */
  turnSeat: number | null = null;

  defiTimer: NodeJS.Timeout | null = null;
  defiDeadline: number | null = null;
  /** Signature du défi armé : le décompte repart quand elle change. */
  defiAnchor: string | null = null;

  /** Recyclage d'une table que plus personne ne regarde. */
  emptyTimer: NodeJS.Timeout | null = null;

  manager: RoomManager | null = null;

  /** Horloge injectable pour les tests. En production : Date.now(). */
  now: () => number = () => Date.now();

  constructor(code: string) {
    this.code = code;
  }

  /** Sièges occupés — humains présents, absents et robots. */
  get activeCount(): number {
    return this.seats.filter((s) => s !== null).length;
  }

  /** Sièges tenus par une socket vivante (les robots n'en ont pas). */
  get connectedCount(): number {
    return this.seats.filter((s) => s !== null && s.socketId !== null).length;
  }

  seatOf(socketId: string): number | null {
    for (let i = 0; i < this.seats.length; i++) {
      if (this.seats[i]?.socketId === socketId) return i;
    }
    return null;
  }

  /**
   * L'échéance armée, dans l'horloge du serveur.
   *
   * Une seule court à la fois : la fenêtre de tap (R30), la pose d'office
   * (R28) ou le défi (R31). C'est ce que le client dessine.
   */
  deadline(): Deadline | null {
    const phase = this.state?.phase;
    if (phase === 'tap-window' && this.tapDeadline !== null) {
      return { kind: 'tap', at: this.tapDeadline, durationMs: this.tapWindowDurationMs };
    }
    if (phase === 'defi' && this.defiDeadline !== null) {
      return { kind: 'defi', at: this.defiDeadline, durationMs: DEFI_TIMEOUT_MS };
    }
    if (phase === 'pose' && this.turnDeadline !== null) {
      return { kind: 'turn', at: this.turnDeadline, durationMs: TURN_TIMEOUT_MS };
    }
    return null;
  }

  /** Occupation par siège, telle qu'elle part dans `room:state`. */
  seatInfos(): SeatInfo[] {
    return this.seats.map((s, seat) => ({
      seat,
      name: s?.name ?? '',
      occupied: s !== null,
      ready: s?.ready ?? false,
      connected: s !== null && (s.socketId !== null || s.isBot || s.standIn),
      isBot: s?.isBot ?? false,
      standIn: s?.standIn ?? false,
      disconnectedUntil: s?.disconnectedUntil ?? null,
    }));
  }
}

/** Ce qu'un join réussi rend à son auteur. */
export interface JoinResult {
  seat: number;
  view: GameView;
  /** Secret de reprise à conserver côté client. */
  token: string;
}

/**
 * Gestionnaire de tables : création, join, reprise de siège, arbitrage du tap,
 * minuteries, robots, revanche. Aucune règle de jeu — tout est délégué au
 * moteur via `applyAction`.
 */
export class RoomManager {
  private rooms = new Map<string, Room>();

  /**
   * Diffusion d'un pas de jeu : appelé après chaque mutation d'état (action
   * joueur, minuterie, robot). `app.ts` le branche pour émettre events + vues.
   */
  onStep: ((room: Room, step: GameStep, before: GameState) => void) | null = null;

  /**
   * Diffusion d'un changement sans pas de jeu : arrivée, départ, absence,
   * reprise de siège, robot installé. Le salon en vit entièrement.
   */
  onSync: ((room: Room) => void) | null = null;

  /** Message court vers un siège (`seat`) ou vers toute la table (`null`). */
  onNotice:
    | ((room: Room, seat: number | null, message: string, tone: 'info' | 'error') => void)
    | null = null;

  /** Verdict officiel d'un tap, pour toute la table (`game:verdict`). */
  onVerdict: ((room: Room, verdict: TapVerdict) => void) | null = null;

  /**
   * Tire un code de table au hasard cryptographique, inédit parmi les tables
   * ouvertes. Quatre lettres sans I ni O (pas de confusion avec 1 et 0) :
   * 24⁴ ≈ 330 000 codes, impossibles à deviner l'un après l'autre.
   */
  private newCode(): string {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const octets = new Uint8Array(4);
    for (;;) {
      crypto.getRandomValues(octets);
      // 240 = 10 × 24 : on écarte les octets au-delà pour garder un tirage uniforme.
      if (octets.some((o) => o >= 240)) continue;
      const code = Array.from(octets, (o) => letters[o % letters.length]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }

  // ── salon ──────────────────────────────────────────────────────────────

  /** Crée une table, place le créateur au seat 0, renvoie le code. */
  createRoom(socket: Socket, options?: unknown, name?: string): string {
    const code = this.newCode();
    const room = new Room(code);
    room.manager = this;
    room.options = sanitizeOptions(options);
    room.seats[0] = this.newSeat(sanitizeName(name, 0), socket.id, false);
    this.rooms.set(code, room);
    socket.data.roomCode = code;
    socket.data.seat = 0;
    socket.join(code);
    return code;
  }

  /**
   * Rejoint une table, ou **reprend son siège** si le jeton correspond.
   *
   * La reprise passe avant tout le reste : c'est la seule porte ouverte quand
   * la partie a commencé, et elle vaut aussi bien pour un rechargement de page
   * que pour une coupure de réseau.
   */
  joinRoom(
    socket: Socket,
    roomCode: string,
    name?: string,
    token?: string,
  ): JoinResult | { error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { error: 'Table introuvable' };

    if (typeof token === 'string' && token.length > 0) {
      const seat = room.seats.findIndex((s) => s !== null && s.token === token);
      if (seat !== -1) return this.reattach(room, seat, socket, name);
    }

    if (room.state !== null) return { error: 'Partie déjà commencée' };
    const freeSeat = room.seats.findIndex((s) => s === null);
    if (freeSeat === -1) return { error: 'Table pleine' };

    const seat = this.newSeat(sanitizeName(name, freeSeat), socket.id, false);
    room.seats[freeSeat] = seat;
    socket.data.roomCode = roomCode;
    socket.data.seat = freeSeat;
    socket.join(roomCode);
    this.cancelEmptyTimer(room);
    return {
      seat: freeSeat,
      view: viewFor(this.emptyState(room), freeSeat),
      token: seat.token,
    };
  }

  /**
   * Reprise d'un siège gardé.
   *
   * Le siège n'a jamais été libéré : on lui rebranche une socket, on annule le
   * délai de grâce et on congédie le robot suppléant. Rien de l'état de jeu ne
   * bouge — c'est le point : reprendre sa place ne doit rien coûter à personne.
   */
  private reattach(room: Room, seat: number, socket: Socket, name?: string): JoinResult {
    const entry = room.seats[seat]!;
    entry.socketId = socket.id;
    entry.disconnectedUntil = null;
    entry.standIn = false;
    if (entry.graceTimer) clearTimeout(entry.graceTimer);
    entry.graceTimer = null;
    if (typeof name === 'string' && name.trim().length > 0) {
      entry.name = sanitizeName(name, seat);
    }
    socket.data.roomCode = room.code;
    socket.data.seat = seat;
    socket.join(room.code);
    this.cancelEmptyTimer(room);
    this.scheduleBots(room);
    const view = room.state ? viewFor(room.state, seat) : viewFor(this.emptyState(room), seat);
    return { seat, view, token: entry.token };
  }

  /** Installe un robot serveur à la première place libre. */
  addBot(socket: Socket, level?: BotLevel): { seat: number } | { error: string } {
    const room = this.rooms.get(String(socket.data?.roomCode));
    if (!room) return { error: 'Table introuvable' };
    if (room.state !== null) return { error: 'Partie déjà commencée' };
    const free = room.seats.findIndex((s) => s === null);
    if (free === -1) return { error: 'Table pleine' };
    const taken = new Set(room.seats.map((s) => s?.name));
    const name = BOT_NAMES.find((candidate) => !taken.has(candidate)) ?? `Robot ${String(free + 1)}`;
    const entry = this.newSeat(name, null, true, level);
    // Un robot est prêt par construction : il n'a personne à attendre.
    entry.ready = true;
    room.seats[free] = entry;
    this.onSync?.(room);
    return { seat: free };
  }

  /** Retire un robot installé au salon. */
  removeBot(socket: Socket, seat: number): { ok: true } | { error: string } {
    const room = this.rooms.get(String(socket.data?.roomCode));
    if (!room) return { error: 'Table introuvable' };
    if (room.state !== null) return { error: 'Partie déjà commencée' };
    const entry = room.seats[seat];
    if (!entry || !entry.isBot) return { error: 'Aucun robot à cette place' };
    this.clearSeatTimers(entry);
    room.seats[seat] = null;
    this.reseat(room);
    this.onSync?.(room);
    return { ok: true };
  }

  /** Marque un joueur prêt / pas prêt. */
  setReady(socket: Socket, ready: boolean): void {
    const room = this.rooms.get(String(socket.data?.roomCode));
    if (!room) return;
    const seat = room.seatOf(socket.id);
    if (seat === null) return;
    room.seats[seat]!.ready = ready;
  }

  /** Démarre la partie si 2+ joueurs tous prêts. Renvoie la vue initiale. */
  startIfReady(roomCode: string): GameView | null {
    const room = this.rooms.get(roomCode);
    if (!room || room.state !== null) return null;
    // Les sièges sont recalés AVANT la création : le moteur numérote de 0 à
    // n-1, un trou dans la table lui ferait distribuer des mains à des sièges
    // que personne n'occupe.
    this.reseat(room);
    const players = room.seats.filter((s) => s !== null);
    if (players.length < MIN_PLAYERS) return null;
    if (!players.every((s) => s.ready)) return null;
    const seed = `${roomCode}-${this.seedCounter()}`;
    room.hasard = uniteDe(createSeededRng(hashSeed(`${seed}-hasard`)));
    room.state = createGame(
      { playerCount: players.length, options: room.options, seed },
      createSeededRng(hashSeed(seed)),
    );
    this.resetRound(room);
    this.armTimers(room, null);
    this.scheduleBots(room);
    return viewFor(room.state, 0);
  }

  // ── jeu ────────────────────────────────────────────────────────────────

  /** Gère une pose : tempo par joueur puis application moteur. */
  handlePose(socket: Socket): GameStep | null {
    const room = this.rooms.get(String(socket.data?.roomCode));
    if (!room?.state) return null;
    const seat = room.seatOf(socket.id);
    if (seat === null) return null;
    return this.poseFor(room, seat);
  }

  /**
   * Pose d'un siège, robot ou humain.
   *
   * Le tempo R29 est compté **par joueur** : il protège d'un doigt qui reste
   * appuyé, pas de la table qui joue vite. Partagé, il faisait avaler la pose
   * d'un joueur parce qu'un autre venait de poser — et sans un mot.
   */
  private poseFor(room: Room, seat: number): GameStep | null {
    const entry = room.seats[seat];
    if (!entry) return null;
    const at = room.now();
    if (at - entry.lastPoseAt < TEMPO_MIN_MS) {
      this.onNotice?.(room, seat, 'Trop vite — laissez la carte se poser.', 'error');
      return null;
    }
    entry.lastPoseAt = at;
    return this.apply(room, seat, (st, rng) => applyAction(st, { type: 'pose' }, rng, seat));
  }

  /**
   * Gère un tap : horodatage serveur à la réception, puis arbitrage différé.
   *
   * Pendant une fenêtre ouverte, le tap n'est pas résolu tout de suite : il
   * rejoint la file d'arbitrage et l'accusé est retenu. Hors fenêtre, rien à
   * arbitrer — c'est un « trop tard » (R20) ou un faux tap (R21), traité
   * sur-le-champ.
   */
  handleSlap(socket: Socket, payload?: SlapPayload | readonly number[], ack?: SlapAck): GameStep | null {
    const room = this.rooms.get(String(socket.data?.roomCode));
    if (!room?.state) {
      ack?.({ ok: true });
      return null;
    }
    const seat = room.seatOf(socket.id);
    if (seat === null) {
      ack?.({ ok: true });
      return null;
    }
    return this.recordTap(room, seat, room.now(), ack, readTiming(payload));
  }

  /** Aller-retour mesuré par un client (`clock:sync`) : il borne sa compensation. */
  noteRtt(socket: Socket, rttMs: unknown): void {
    if (typeof rttMs !== 'number' || !Number.isFinite(rttMs)) return;
    const room = this.rooms.get(String(socket.data?.roomCode));
    const seat = room?.seatOf(socket.id);
    if (!room || seat === null || seat === undefined) return;
    const entry = room.seats[seat];
    if (entry) entry.rttMs = Math.round(Math.min(1000, Math.max(0, rttMs)));
  }

  /**
   * Score d'un tap : sa réaction compensée (R33, voir `protocol.ts`).
   *
   * Le surcoût réseau et affichage déclaré n'est crédité que jusqu'à
   * l'allocation du siège ; le score ne descend jamais sous
   * {@link TAP_MIN_REACTION_MS}.
   */
  private tapScore(room: Room, seat: number, receivedAt: number, timing: TapTiming): number {
    const openAt = room.tapWindowOpenAt ?? receivedAt;
    const elapsed = Math.max(0, receivedAt - openAt);
    const rtt = timing.rttMs ?? room.seats[seat]?.rttMs ?? TAP_DEFAULT_RTT_MS;
    const allowance = Math.min(TAP_MAX_OVERHEAD_MS, rtt + POSE_MS + TAP_DISPLAY_SLACK_MS);
    let credited = allowance;
    if (isTime(timing.at) && isTime(timing.vu) && timing.at >= timing.vu) {
      const declared = Math.max(TAP_MIN_REACTION_MS, timing.at - timing.vu);
      credited = Math.min(allowance, Math.max(0, elapsed - declared));
    }
    return Math.max(TAP_MIN_REACTION_MS, Math.round(elapsed - credited));
  }

  private recordTap(
    room: Room,
    seat: number,
    receivedAt: number,
    ack?: SlapAck,
    timing: TapTiming = {},
  ): GameStep | null {
    if (!room.state) {
      ack?.({ ok: true });
      return null;
    }

    if (room.state.phase === 'tap-window') {
      // Dans la grâce de fin de fenêtre, seuls comptent les taps partis à temps.
      const deadline = room.tapDeadline;
      if (deadline !== null && receivedAt > deadline) {
        const rtt = timing.rttMs ?? room.seats[seat]?.rttMs ?? TAP_DEFAULT_RTT_MS;
        const pressedAt = isTime(timing.at) ? timing.at : receivedAt - rtt / 2;
        if (pressedAt > deadline) {
          ack?.(slapAck('trop-tard', { retard: Math.round(pressedAt - deadline) }));
          this.onVerdict?.(room, { kind: 'trop-tard', seat, ecartMs: Math.round(pressedAt - deadline) });
          return null;
        }
      }
      const score = this.tapScore(room, seat, receivedAt, timing);
      room.pendingTaps.push({ seat, receivedAt, score, tiebreak: Math.random(), ack });
      this.scheduleArbitration(room);
      return null;
    }

    // Hors fenêtre, un tap répété est un faux tap répété (R21) : sans garde,
    // une main crispée de quinze taps en 700 ms brûle quinze cartes (P1-5).
    // Le tempo est celui de la pose (R29/R38), par joueur, jamais par table.
    const entry = room.seats[seat];
    if (entry && receivedAt - entry.lastTapAt < TEMPO_MIN_MS) {
      this.onNotice?.(room, seat, 'Trop vite — un faux tap suffit.', 'error');
      ack?.(slapAck('ignore'));
      return null;
    }
    if (entry) entry.lastTapAt = receivedAt;

    // Hors fenêtre : l'écart se mesure sur le tap gagnant de la fenêtre
    // précédente, ce qui rend un « trop tard » chiffré et honnête (R20).
    const retard = this.lateRetard(room, seat, receivedAt);
    const handBefore = room.state.hands[seat]?.length ?? 0;
    const step = this.apply(room, seat, (st, rng) =>
      applyAction(st, { type: 'slap', retard }, rng, seat),
    );
    if (step === null) {
      ack?.(slapAck('refuse'));
      return null;
    }
    if (step.events.some((e) => e.type === 'false-slap')) {
      const brule = (step.state.hands[seat]?.length ?? 0) < handBefore;
      const elimine = step.events.some((e) => e.type === 'player-eliminated' && e.seat === seat);
      ack?.(slapAck('faux-tap', { brule }));
      this.onVerdict?.(room, { kind: 'faux-tap', seat, brule, elimine });
    } else {
      const ecartMs = retard[seat] ?? 0;
      ack?.(slapAck('trop-tard', { retard: ecartMs }));
      this.onVerdict?.(room, { kind: 'trop-tard', seat, ecartMs });
    }
    return step;
  }

  /**
   * Programme l'arbitrage au plus tôt où le verdict ne peut plus changer.
   *
   * Un tap reçu plus tard ne peut avoir un meilleur score que s'il a eu plus
   * de surcoût réseau : au plus {@link TAP_MAX_OVERHEAD_MS}. Passé
   * `ouverture + meilleur score + plafond`, plus personne ne peut passer
   * devant. En pratique, le gagnant attend son accusé quelques dizaines de ms.
   */
  private scheduleArbitration(room: Room): void {
    const openAt = room.tapWindowOpenAt ?? room.now();
    const best = Math.min(...room.pendingTaps.map((t) => t.score));
    const resolveAt = Math.max(room.now(), openAt + best + TAP_MAX_OVERHEAD_MS);
    if (room.arbitrationTimer !== null) {
      if (room.arbitrationAt !== null && room.arbitrationAt <= resolveAt) return;
      clearTimeout(room.arbitrationTimer);
    }
    room.arbitrationAt = resolveAt;
    room.arbitrationTimer = later(() => room.manager?.resolveTaps(room), resolveAt - room.now());
  }

  /**
   * Arbitre la fenêtre : gagnant au plus petit score (réaction compensée),
   * égalités tirées au sort, écarts publiés.
   *
   * Si le moteur refuse le plus rapide — un éliminé sans slap-in disponible
   * (R24) — le suivant hérite du tas, et les écarts sont recalculés sur lui.
   */
  resolveTaps(room: Room): void {
    if (room.arbitrationTimer) {
      clearTimeout(room.arbitrationTimer);
      room.arbitrationTimer = null;
    }
    room.arbitrationAt = null;
    const taps = room.pendingTaps;
    room.pendingTaps = [];
    if (taps.length === 0) return;
    if (!room.state) {
      for (const tap of taps) tap.ack?.({ ok: true });
      return;
    }

    taps.sort((a, b) => a.score - b.score || a.tiebreak - b.tiebreak);
    const pileCount = room.state.pile.length + room.state.burned.length;

    let winner: PendingTap | null = null;
    const refused = new Set<number>();
    for (const candidate of taps) {
      if (refused.has(candidate.seat)) continue;
      const retard = this.gaps(room, taps, candidate.score);
      const step = this.apply(room, candidate.seat, (st, rng) =>
        applyAction(st, { type: 'slap', retard }, rng, candidate.seat),
      );
      if (step !== null && step.state.slapWinner === candidate.seat) {
        winner = candidate;
        break;
      }
      refused.add(candidate.seat);
    }

    room.lastResolvedAt = winner?.receivedAt ?? room.tapWindowOpenAt;

    // Tous les taps refusés (éliminés sans slap-in) alors que la fenêtre a
    // déjà expiré pendant l'arbitrage : c'est à nous de la fermer, sinon
    // plus aucune minuterie ne court et la table se fige.
    if (winner === null && room.state?.phase === 'tap-window' && room.tapWindowTimer === null) {
      this.apply(room, null, (st, rng) => applyAction(st, { type: 'tap-window-expired' }, rng));
    }

    const at = room.now();
    const outcomeOf = (seat: number): TapOutcome =>
      winner !== null && winner.seat === seat ? 'gagne' : refused.has(seat) ? 'refuse' : 'double';
    const seen = new Set<number>();
    const verdictTaps: VerdictTap[] = [];
    for (const tap of taps) {
      const ecartMs = winner === null ? 0 : Math.max(0, tap.score - winner.score);
      const outcome = outcomeOf(tap.seat);
      tap.ack?.(slapAck(outcome, { retard: ecartMs, waitedMs: Math.max(0, at - tap.receivedAt), reactionMs: tap.score }));
      if (seen.has(tap.seat)) continue;
      seen.add(tap.seat);
      verdictTaps.push({ seat: tap.seat, outcome, reactionMs: tap.score, ecartMs });
      const entry = room.seats[tap.seat];
      if (entry && outcome === 'double') entry.lostAt = at;
    }
    if (winner !== null) {
      this.onVerdict?.(room, { kind: 'claque', winner: winner.seat, count: pileCount, taps: verdictTaps });
    }
  }

  /**
   * Écarts de chaque tappeur au tap de référence, en millisecondes, sur les
   * scores compensés. Un joueur qui martèle compte pour son meilleur tap.
   */
  private gaps(room: Room, taps: readonly PendingTap[], base: number): number[] {
    const retard = new Array<number>(room.state?.playerCount ?? 0).fill(0);
    const seen = new Set<number>();
    for (const tap of taps) {
      if (tap.seat >= retard.length || seen.has(tap.seat)) continue;
      seen.add(tap.seat);
      retard[tap.seat] = Math.max(0, tap.score - base);
    }
    return retard;
  }

  /**
   * Retard d'un tap hors fenêtre, mesuré sur le tap gagnant précédent (R20).
   *
   * Passé une poignée de secondes, l'écart ne veut plus rien dire : ce n'est
   * plus un « trop tard » mais un faux tap (R21), et publier un retard de
   * plusieurs minutes ne renseignerait personne.
   */
  private lateRetard(room: Room, seat: number, receivedAt: number): number[] {
    const base = new Array<number>(room.state?.playerCount ?? 0).fill(0);
    const reference = room.lastResolvedAt ?? room.tapWindowOpenAt;
    if (reference === null || seat >= base.length) return base;
    const gap = receivedAt - reference;
    if (gap < 0 || gap > TAP_WINDOW_MAX_MS * 2) return base;
    base[seat] = gap;
    return base;
  }

  /** Gère un forfait (R25). */
  handleForfait(socket: Socket): GameStep | null {
    const room = this.rooms.get(String(socket.data?.roomCode));
    if (!room?.state) return null;
    const seat = room.seatOf(socket.id);
    if (seat === null) return null;
    return this.apply(room, seat, (st, rng) =>
      applyAction(st, { type: 'forfait', seat }, rng),
    );
  }

  /** Gère une revanche (M3, R27) : recrée une partie dans la même table. */
  handleRematch(socket: Socket, options?: unknown): GameView | { error: string } {
    const room = this.rooms.get(String(socket.data?.roomCode));
    if (!room) return { error: 'Table introuvable' };
    if (room.state?.phase !== 'over') return { error: 'Partie non terminée' };
    if (options) room.options = sanitizeOptions(options);
    // Les sièges se recalent entre deux parties : ceux qui sont partis à la
    // fin de la précédente ne doivent pas laisser de trou au moteur.
    this.reseat(room);
    const players = room.seats.filter((s) => s !== null);
    if (players.length < MIN_PLAYERS) return { error: 'Pas assez de joueurs' };
    const seed = `${room.code}-${this.seedCounter()}`;
    this.clearTimers(room);
    room.hasard = uniteDe(createSeededRng(hashSeed(`${seed}-hasard`)));
    room.state = createGame(
      { playerCount: players.length, options: room.options, seed },
      createSeededRng(hashSeed(seed)),
    );
    this.resetRound(room);
    this.armTimers(room, null);
    this.scheduleBots(room);
    const seat = room.seatOf(socket.id) ?? 0;
    return viewFor(room.state, seat);
  }

  // ── présence ───────────────────────────────────────────────────────────

  /**
   * Départ volontaire.
   *
   * Au salon, la place est rendue tout de suite. En partie, elle ne peut pas
   * l'être — le moteur a distribué les cartes — donc un robot termine à sa
   * place, et le jeton est renouvelé pour que le partant ne revienne pas.
   */
  handleLeave(socket: Socket): number | null {
    const roomCode = String(socket.data?.roomCode ?? '');
    const room = this.rooms.get(roomCode);
    if (!room) return null;
    const seat = room.seatOf(socket.id);
    if (seat === null) return null;
    const entry = room.seats[seat]!;

    if (this.canReseat(room)) {
      this.clearSeatTimers(entry);
      room.seats[seat] = null;
      this.reseat(room);
    } else {
      if (entry.graceTimer) clearTimeout(entry.graceTimer);
      entry.graceTimer = null;
      entry.socketId = null;
      entry.disconnectedUntil = null;
      entry.standIn = true;
      entry.token = randomUUID();
      this.scheduleBots(room);
    }

    socket.leave(roomCode);
    socket.data.roomCode = '';
    if (room.activeCount === 0) {
      this.clearTimers(room);
      this.cancelEmptyTimer(room);
      this.rooms.delete(roomCode);
      return seat;
    }
    this.scheduleEmptyCheck(room);
    return seat;
  }

  /**
   * Coupure : le siège est marqué **absent**, jamais libéré.
   *
   * C'est le correctif central : un rechargement de page perdait le siège
   * définitivement, et laissait aux autres un fantôme dont les minuteries
   * posaient les cartes. La place reste réclamable par jeton pendant
   * {@link RECONNECT_GRACE_MS} ; au salon en revanche elle est rendue tout de
   * suite, personne n'ayant encore rien engagé.
   */
  handleDisconnect(socket: Socket): number | null {
    const roomCode = String(socket.data?.roomCode ?? '');
    const room = this.rooms.get(roomCode);
    if (!room) return null;
    const seat = room.seatOf(socket.id);
    if (seat === null) return null;
    const entry = room.seats[seat]!;

    if (this.canReseat(room)) {
      this.clearSeatTimers(entry);
      room.seats[seat] = null;
      this.reseat(room);
    } else {
      entry.socketId = null;
      entry.disconnectedUntil = room.now() + RECONNECT_GRACE_MS;
      if (entry.graceTimer) clearTimeout(entry.graceTimer);
      entry.graceTimer = later(() => room.manager?.onGraceExpired(room, seat), RECONNECT_GRACE_MS);
      this.onNotice?.(room, null, `${entry.name} s’est déconnecté.`, 'info');
    }

    socket.leave(roomCode);
    if (room.activeCount === 0) {
      this.clearTimers(room);
      this.cancelEmptyTimer(room);
      this.rooms.delete(roomCode);
      return seat;
    }
    this.scheduleEmptyCheck(room);
    return seat;
  }

  /** Fin du délai de reprise : un robot prend la place, la table repart. */
  onGraceExpired(room: Room, seat: number): void {
    const entry = room.seats[seat];
    if (!entry || entry.socketId !== null) return;
    entry.graceTimer = null;
    entry.disconnectedUntil = null;
    entry.standIn = true;
    entry.ready = true;
    this.onNotice?.(room, null, `${entry.name} est absent : un robot joue à sa place.`, 'info');
    this.scheduleBots(room);
    this.onSync?.(room);
  }

  /** Pour les tests : récupère l'état d'une table. */
  getRoom(roomCode: string): Room | undefined {
    return this.rooms.get(roomCode);
  }

  /** Jeton de reprise d'un siège — à ne rendre qu'à son propriétaire. */
  seatToken(roomCode: string, seat: number): string | null {
    return this.rooms.get(roomCode)?.seats[seat]?.token ?? null;
  }

  // ── robots ─────────────────────────────────────────────────────────────

  /**
   * Programme le prochain geste de chaque siège tenu par un robot.
   *
   * Appelé après chaque pas de jeu : les minuteries précédentes sont annulées
   * d'abord, sans quoi un robot jouerait deux fois pour une seule intention.
   * `chooseAction` (moteur) dit s'il peut poser ou taper ; le serveur décide
   * s'il repère le déclencheur, quand il tape (réseau et affichage simulés
   * compris), et s'il se trompe (voir `timing.ts`).
   */
  private scheduleBots(room: Room, holdMs = 0, events: readonly GameEvent[] = []): void {
    const posed = events.some((e) => e.type === 'card-placed');
    for (let seat = 0; seat < room.seats.length; seat++) {
      const entry = room.seats[seat];
      if (!entry) continue;
      if (entry.botTimer) {
        clearTimeout(entry.botTimer);
        entry.botTimer = null;
      }
      // Une claque déjà en route ne s'annule pas : le doigt est parti.
      const tapInFlight = entry.tapTimer !== null && room.state?.phase === 'tap-window';
      if (entry.tapTimer && !tapInFlight) {
        clearTimeout(entry.tapTimer);
        entry.tapTimer = null;
      }
      if (!room.state || room.state.phase === 'over') continue;
      if (!entry.isBot && !entry.standIn) continue;

      const action = chooseAction(viewFor(room.state, seat), seat);
      if (action?.type === 'pose') {
        const afterLoss = room.now() - entry.lostAt < 3000;
        entry.botTimer = later(
          () => room.manager?.botPose(room, seat),
          holdMs + botPoseMs(entry.level, room.hasard, afterLoss),
        );
      }
      if (room.state.phase === 'tap-window') {
        if (tapInFlight || room.pendingTaps.some((tap) => tap.seat === seat)) continue;
        if (action?.type === 'slap') this.scheduleBotSlap(room, seat);
      } else if (posed) {
        this.maybeBotFalseTap(room, seat);
      }
    }
  }

  /** Un robot qui a repéré le déclencheur tape après son trajet complet. */
  private scheduleBotSlap(room: Room, seat: number): void {
    const entry = room.seats[seat]!;
    const st = room.state!;
    const trigger = primaryTrigger(detectTriggers(st.pile, st.burned, st.options)) ?? 'paire';
    // Un éliminé guette moins bien le retour en jeu.
    const eliminated = st.eliminated[seat] ?? false;
    if (!botSpots(entry.level, trigger, room.hasard) || (eliminated && room.hasard() < 0.2)) return;
    const path = botPath(room.hasard);
    const reaction = botReactionMs(entry.level, room.hasard, trigger);
    const openedAt = room.tapWindowOpenAt ?? room.now();
    const vu = openedAt + path.downMs + path.displayMs;
    const at = vu + reaction;
    const arrival = at + path.upMs;
    const timing: TapTiming = { vu, at, rttMs: path.downMs + path.upMs };
    entry.tapTimer = later(() => room.manager?.botSlap(room, seat, timing), arrival - room.now());
  }

  /**
   * Faux tap d'un robot : rare, plus fréquent quand le tas « ressemble » à un
   * déclencheur (presque une suite, une paire masquée par un défi).
   */
  private maybeBotFalseTap(room: Room, seat: number): void {
    const entry = room.seats[seat]!;
    const st = room.state!;
    if ((st.hands[seat]?.length ?? 0) === 0 || (st.eliminated[seat] ?? false)) return;
    if (!botFalseTaps(entry.level, tempting(st.pile), room.hasard)) return;
    const path = botPath(room.hasard);
    const delay = path.downMs + path.displayMs + botReactionMs(entry.level, room.hasard, 'suite') + path.upMs;
    const actionCount = st.actionCount;
    entry.tapTimer = later(() => {
      entry.tapTimer = null;
      // Le moment est passé : une autre carte est tombée entre-temps.
      if (room.state?.actionCount !== actionCount) return;
      room.manager?.recordTap(room, seat, room.now());
    }, delay);
  }

  /** Un robot pose. Repasse par le même chemin qu'un humain (tempo compris). */
  botPose(room: Room, seat: number): void {
    const entry = room.seats[seat];
    if (!entry || (!entry.isBot && !entry.standIn)) return;
    entry.botTimer = null;
    if (!room.state || room.state.turn !== seat) return;
    if (room.state.phase !== 'pose' && room.state.phase !== 'defi') return;
    this.poseFor(room, seat);
  }

  /** Un robot tape. Même file d'arbitrage que les humains : aucun passe-droit. */
  botSlap(room: Room, seat: number, timing: TapTiming = {}): void {
    const entry = room.seats[seat];
    if (!entry || (!entry.isBot && !entry.standIn)) return;
    entry.tapTimer = null;
    if (room.state?.phase !== 'tap-window') return;
    this.recordTap(room, seat, room.now(), undefined, timing);
  }

  // ── internes ───────────────────────────────────────────────────────────

  private newSeat(name: string, socketId: string | null, isBot: boolean, level?: BotLevel): RoomSeat {
    return {
      socketId,
      token: randomUUID(),
      name,
      ready: false,
      isBot,
      standIn: false,
      level: level ?? 'correct',
      disconnectedUntil: null,
      graceTimer: null,
      botTimer: null,
      lastPoseAt: 0,
      lastTapAt: 0,
      rttMs: null,
      tapTimer: null,
      lostAt: 0,
    };
  }

  /** Une table sans partie (ou terminée) peut renuméroter ses sièges. */
  private canReseat(room: Room): boolean {
    return room.state === null || room.state.phase === 'over';
  }

  /**
   * Recale les sièges sur `0..n-1`.
   *
   * Le moteur déduit tout du numéro de siège : un trou dans la numérotation
   * lui ferait distribuer une main à une place vide, et le joueur assis plus
   * loin recevrait une vue sans cartes. On ne recale jamais en cours de
   * partie, où les sièges sont figés.
   */
  private reseat(room: Room): void {
    if (!this.canReseat(room)) return;
    const occupied = room.seats.filter((s): s is RoomSeat => s !== null);
    room.seats = new Array<RoomSeat | null>(MAX_PLAYERS).fill(null);
    occupied.forEach((entry, index) => {
      room.seats[index] = entry;
    });
  }

  /** Compteur de seeds monotone (évite deux parties identiques). */
  private seedCounter(): number {
    return Date.now();
  }

  /** Remet à zéro tout ce qui appartient à une manche et non à la table. */
  private resetRound(room: Room): void {
    room.pendingTaps = [];
    room.tapWindowOpenAt = null;
    room.tapDeadline = null;
    room.lastResolvedAt = null;
    for (const entry of room.seats) {
      if (entry) {
        entry.lastPoseAt = 0;
        entry.lastTapAt = 0;
      }
    }
  }

  /** État « vide » projetable avant le start (options + occupation réelle). */
  private emptyState(room: Room): GameState {
    return {
      options: room.options,
      // Le compte réel, jamais `Math.max(2, …)` : gonfler l'occupation faisait
      // apparaître un adversaire fantôme au salon quand on était seul.
      playerCount: Math.max(1, room.activeCount),
      turn: 0,
      direction: 1,
      hands: [],
      pile: [],
      burned: [],
      phase: 'pose',
      challenger: null,
      defiSeat: null,
      defiTriesLeft: 0,
      defiRank: null,
      slapWinner: null,
      retard: [],
      eliminated: [],
      winner: null,
      seed: '',
      actionCount: 0,
    };
  }

  /** Vue de repos d'un siège quand aucune partie ne court. */
  lobbyView(room: Room, seat: number): GameView {
    return room.state ? viewFor(room.state, seat) : viewFor(this.emptyState(room), seat);
  }

  /**
   * Applique un pas moteur : met à jour l'état, réarme les minuteries,
   * reprogramme les robots, puis diffuse. NE choisit pas quoi émettre — c'est
   * le rôle de `app.ts`, qui reçoit le step.
   */
  private apply(
    room: Room,
    actor: number | null,
    fn: (state: GameState, rng: Rng) => GameStep,
  ): GameStep | null {
    if (!room.state) return null;
    const before = room.state;
    const previousPhase = before.phase;
    try {
      const step = fn(before, this.rng(room));
      room.state = step.state;
      this.armTimers(room, previousPhase);
      // Un robot attend que le récit du pas soit joué à l'écran (pacing.ts) :
      // sinon il pose pendant que le tas vole encore vers le gagnant.
      this.scheduleBots(room, displayHold(step.events), step.events);
      this.onStep?.(room, step, before);
      return step;
    } catch (e) {
      if (e instanceof IllegalActionError) {
        // Action illégale : la table n'est pas cassée, mais le joueur a droit
        // à une explication — un refus muet est le pire des deux mondes.
        if (actor !== null) {
          this.onNotice?.(room, actor, e.message, 'error');
          return null;
        }
        // Une minuterie refusée par le moteur ne doit JAMAIS laisser la table
        // sans minuterie : c'est ainsi qu'elle se figeait (audit n° 1). On
        // le trace, et on réarme d'après la phase courante.
        console.error(`[${room.code}] minuterie refusée par le moteur :`, e.message);
        this.recover(room);
        return null;
      }
      throw e;
    }
  }

  /**
   * Remet une table en état d'attendre quelque chose.
   *
   * Filet de sécurité, pas un chemin normal : toutes les minuteries sont
   * nettoyées puis réarmées d'après la phase, de sorte qu'une partie en cours
   * a toujours une échéance qui court.
   */
  private recover(room: Room): void {
    this.clearTapWindow(room);
    this.clearTurnTimer(room);
    this.clearDefiTimer(room);
    this.armTimers(room, null);
    this.scheduleBots(room);
  }

  /**
   * Réarme les minuteries selon la phase courante.
   *
   * Deux fautes corrigées ici, et elles se voyaient en jeu :
   *
   * - on n'armait jamais sans avoir nettoyé la minuterie précédente : les
   *   poses d'office s'accumulaient et tombaient sans prévenir ;
   * - on rouvrait la fenêtre de tap à chaque pas, y compris quand la phase
   *   n'avait pas changé : un faux tap d'un voisin rallongeait la fenêtre de
   *   tout le monde et effaçait les taps déjà en file.
   */
  private armTimers(room: Room, previousPhase: GameState['phase'] | null): void {
    if (!room.state) return;
    const state = room.state;

    if (state.phase === 'tap-window') {
      this.clearTurnTimer(room);
      this.clearDefiTimer(room);
      // Fenêtre déjà ouverte : on ne la rouvre pas, elle court toujours.
      if (room.tapWindowTimer === null) this.openTapWindow(room);
      return;
    }

    this.clearTapWindow(room);

    if (state.phase === 'pose') {
      this.clearDefiTimer(room);
      const sameHolder =
        previousPhase === 'pose' && room.turnTimer !== null && room.turnSeat === state.turn;
      if (!sameHolder) this.armTurnTimer(room);
      return;
    }

    if (state.phase === 'defi') {
      this.clearTurnTimer(room);
      const anchor = `${String(state.defiSeat)}:${String(state.defiTriesLeft)}`;
      if (room.defiTimer === null || room.defiAnchor !== anchor) this.armDefiTimer(room, anchor);
      return;
    }

    // 'resolved' ou 'over' : plus rien n'est attendu de personne.
    this.clearTimers(room);
  }

  /** Ouvre la fenêtre de tap (R30) et publie son échéance. */
  private openTapWindow(room: Room): void {
    const st = room.state;
    const trigger = st ? primaryTrigger(detectTriggers(st.pile, st.burned, st.options)) : null;
    room.tapWindowDurationMs = tapWindowMs(trigger);
    room.tapWindowOpenAt = room.now();
    room.tapDeadline = room.tapWindowOpenAt + room.tapWindowDurationMs;
    // L'échéance publiée est la vraie ; la minuterie attend la grâce en plus,
    // pour qu'un tap parti à temps mais arrivé après ne soit pas un faux tap.
    room.tapWindowTimer = later(
      () => room.manager?.onTapWindowTimeout(room),
      room.tapWindowDurationMs + TAP_ARBITRATION_MS,
    );
  }

  private armTurnTimer(room: Room): void {
    this.clearTurnTimer(room);
    if (!room.state) return;
    room.turnSeat = room.state.turn;
    room.turnDeadline = room.now() + TURN_TIMEOUT_MS;
    room.turnTimer = later(() => room.manager?.onTurnTimeout(room), TURN_TIMEOUT_MS);
  }

  private armDefiTimer(room: Room, anchor: string): void {
    this.clearDefiTimer(room);
    room.defiAnchor = anchor;
    room.defiDeadline = room.now() + DEFI_TIMEOUT_MS;
    room.defiTimer = later(() => room.manager?.onDefiTimeout(room), DEFI_TIMEOUT_MS);
  }

  /** Fin de la fenêtre de tap : arbitrage si quelqu'un a tapé, sinon R22. */
  onTapWindowTimeout(room: Room): void {
    room.tapWindowTimer = null;
    if (!room.state) return;
    // Un arbitrage en vol a le dernier mot : un tap parti dans la fenêtre ne
    // doit pas être perdu parce que la fenêtre se ferme pendant qu'on compte.
    if (room.arbitrationTimer !== null) return;
    if (room.pendingTaps.length > 0) {
      this.resolveTaps(room);
      return;
    }
    // Personne n'a tapé : le moteur ferme la fenêtre (R22). Il sait, lui, si
    // le poseur a encore des cartes, qui est éliminé et si la partie est
    // finie — forcer la phase d'ici figeait la table quand la dernière carte
    // venait d'être posée (audit n° 1).
    this.apply(room, null, (st, rng) => applyAction(st, { type: 'tap-window-expired' }, rng));
  }

  /** Timeout de tour : pose automatique (R28). */
  onTurnTimeout(room: Room): void {
    room.turnTimer = null;
    room.turnSeat = null;
    if (!room.state) return;
    this.apply(room, null, (st, rng) => applyAction(st, { type: 'timeout-pose' }, rng));
  }

  /** Timeout de défi : le challenger ramasse (R31). */
  onDefiTimeout(room: Room): void {
    room.defiTimer = null;
    room.defiAnchor = null;
    if (!room.state) return;
    this.apply(room, null, (st, rng) => applyAction(st, { type: 'timeout-defi' }, rng));
  }

  /** Rng déterministe par table + actionCount (reproductibilité). */
  private rng(room: Room): Rng {
    return createSeededRng(hashSeed(room.code + ':' + String(room.state?.actionCount ?? 0)));
  }

  private clearTapWindow(room: Room): void {
    if (room.tapWindowTimer) {
      clearTimeout(room.tapWindowTimer);
      room.tapWindowTimer = null;
    }
    room.tapWindowOpenAt = null;
    room.tapDeadline = null;
    if (room.arbitrationTimer) {
      clearTimeout(room.arbitrationTimer);
      room.arbitrationTimer = null;
    }
    room.arbitrationAt = null;
    // Des taps restés en file ne seront jamais arbitrés : on libère leurs
    // accusés, sinon le client attend une réponse qui ne viendra pas.
    if (room.pendingTaps.length > 0) {
      for (const tap of room.pendingTaps) tap.ack?.(slapAck('trop-tard'));
      room.pendingTaps = [];
    }
  }

  private clearTurnTimer(room: Room): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnDeadline = null;
    room.turnSeat = null;
  }

  private clearDefiTimer(room: Room): void {
    if (room.defiTimer) {
      clearTimeout(room.defiTimer);
      room.defiTimer = null;
    }
    room.defiDeadline = null;
    room.defiAnchor = null;
  }

  /** Arrête toutes les minuteries d'une table (y compris celles des sièges). */
  private clearTimers(room: Room): void {
    this.clearTapWindow(room);
    this.clearTurnTimer(room);
    this.clearDefiTimer(room);
    for (const entry of room.seats) {
      if (entry) this.clearSeatTimers(entry);
    }
  }

  private clearSeatTimers(entry: RoomSeat): void {
    if (entry.graceTimer) clearTimeout(entry.graceTimer);
    entry.graceTimer = null;
    if (entry.botTimer) clearTimeout(entry.botTimer);
    entry.botTimer = null;
    if (entry.tapTimer) clearTimeout(entry.tapTimer);
    entry.tapTimer = null;
  }

  /**
   * Recyclage d'une table sans personne.
   *
   * On ne supprime pas dès la dernière déconnexion : ce serait annuler le
   * délai de reprise au moment précis où il sert. On attend qu'il ait expiré.
   */
  private scheduleEmptyCheck(room: Room): void {
    this.cancelEmptyTimer(room);
    if (room.connectedCount > 0) return;
    room.emptyTimer = later(() => {
      if (room.connectedCount > 0) return;
      this.clearTimers(room);
      this.rooms.delete(room.code);
    }, RECONNECT_GRACE_MS);
  }

  private cancelEmptyTimer(room: Room): void {
    if (room.emptyTimer) clearTimeout(room.emptyTimer);
    room.emptyTimer = null;
  }
}

/** Hash FNV-1a 32 bits → seed entière positive. */
function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

/** Un horodatage utilisable venu du réseau. */
function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Ce que le serveur retient d'une charge utile de tap. */
function readTiming(payload: unknown): TapTiming {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return {};
  const raw = payload as Record<string, unknown>;
  const timing: TapTiming = {};
  if (isTime(raw.at)) timing.at = raw.at;
  if (isTime(raw.vu)) timing.vu = raw.vu;
  return timing;
}

/** Un accusé de tap complet. */
function slapAck(
  outcome: TapOutcome,
  extra: { retard?: number; waitedMs?: number; brule?: boolean; reactionMs?: number | null } = {},
): SlapAckResult {
  return {
    ok: true,
    outcome,
    won: outcome === 'gagne',
    retard: extra.retard ?? 0,
    waitedMs: extra.waitedMs ?? 0,
    brule: extra.brule ?? false,
    reactionMs: extra.reactionMs ?? null,
  };
}

/**
 * Un tas qui « ressemble » à un déclencheur sans en être un : deux valeurs
 * voisines sur le dessus, ou une paire juste sous la carte du dessus.
 */
function tempting(pile: readonly string[]): boolean {
  const n = pile.length;
  if (n < 2) return false;
  const top = NATURAL_RANK_ORDER[rankOf(pile[n - 1] as never)];
  const prev = NATURAL_RANK_ORDER[rankOf(pile[n - 2] as never)];
  if (Math.abs(top - prev) === 1) return true;
  if (n >= 3 && rankOf(pile[n - 2] as never) === rankOf(pile[n - 3] as never)) return true;
  return false;
}

/** Tire un réel dans [0, 1) d'un générateur à graine, comme `Math.random`. */
function uniteDe(rng: Rng): () => number {
  return () => rng.nextInt(2 ** 30) / 2 ** 30;
}
