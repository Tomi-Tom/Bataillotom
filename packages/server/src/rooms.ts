import type { Socket } from 'socket.io';
import {
  applyAction,
  createGame,
  viewFor,
  sanitizeOptions,
  createSeededRng,
  type GameState,
  type GameStep,
  type GameView,
  type RoomOptions,
  type Rng,
  IllegalActionError,
} from '@bataillotom/engine';
import {
  TURN_TIMEOUT_MS,
  TEMPO_MIN_MS,
  TAP_WINDOW_MS,
  DEFI_TIMEOUT_MS,
} from './timing.js';

/** Siège occupé dans une room. */
interface RoomSeat {
  socketId: string;
  ready: boolean;
}

/** Tap en attente de résolution (horodaté serveur à la réception). */
interface PendingTap {
  seat: number;
  receivedAt: number;
}

/**
 * Room = un code, une liste de sièges, un état moteur, des timers et
 * l'arbitrage tap. Le `RoomManager` est l'autorité : il reçoit les actions,
 * horodate les taps, calcule le retard et délègue au moteur pur.
 *
 * Les callbacks de timer ne capturent PAS le manager : ils appellent des
 * méthodes statiques qui retrouvent le manager via `Room.manager`. Une room
 * appartient toujours à un seul manager, et un manager ne tourne que dans un
 * seul processus — donc cette réf est sûre.
 */
export class Room {
  readonly code: string;
  seats: (RoomSeat | null)[] = [];
  state: GameState | null = null;
  options: RoomOptions = sanitizeOptions(undefined);
  tapWindowOpenAt: number | null = null;
  pendingTaps: PendingTap[] = [];
  tapWindowTimer: NodeJS.Timeout | null = null;
  turnTimer: NodeJS.Timeout | null = null;
  defiTimer: NodeJS.Timeout | null = null;
  lastPoseAt = 0;
  /** Référence au manager propriétaire (pour les callbacks timer). */
  manager: RoomManager | null = null;

  /** Horloge injectable pour les tests. En production : Date.now(). */
  now: () => number = () => Date.now();

  constructor(code: string) {
    this.code = code;
  }

  get activeCount(): number {
    return this.seats.filter((s) => s !== null).length;
  }

  seatOf(socketId: string): number | null {
    for (let i = 0; i < this.seats.length; i++) {
      if (this.seats[i]?.socketId === socketId) return i;
    }
    return null;
  }

  /** Ouvre la fenêtre de tap (démarre le timer TAP_WINDOW_MS). */
  openTapWindow(): void {
    this.tapWindowOpenAt = this.now();
    this.pendingTaps = [];
    this.tapWindowTimer = setTimeout(
      () => this.manager?.onTapWindowTimeout(this),
      TAP_WINDOW_MS,
    );
  }
}

/**
 * Gestionnaire de rooms : création, join, start, arbitrage tap, timers,
 * rematch (M3). Aucune logique moteur — tout est délégué à `applyAction`.
 *
 * Les handlers publics (`handlePose`, `handleSlap`, etc.) renvoient le
 * `GameStep` du moteur ({ state, events }) pour que la couche Socket.IO
 * (`app.ts`) puisse diffuser les events précis (card-placed, slap-resolved…)
 * — pas seulement un sync générique.
 */
export class RoomManager {
  private rooms = new Map<string, Room>();
  private counter = 0;
  private lastEvents = new WeakMap<Room, GameStep['events']>();

  /**
   * Hook de diffusion : appelé après chaque mutation d'état (action joueur OU
   * timeout). `app.ts` le branche pour émettre les events + vues aux sockets.
   * Permet aux timeouts (qui ne passent pas par un handler public) d'être
   * diffusés aussi. Optionnel : sans hook, le manager mute juste l'état.
   */
  onStep: ((room: Room, step: GameStep) => void) | null = null;

  /** Génère un code court déterministe (pas de Math.random). */
  private newCode(): string {
    this.counter++;
    const n = this.counter;
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let x = n * 9973 + 1234;
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += letters[x % letters.length]!;
      x = Math.floor(x / letters.length) + 7;
    }
    return code;
  }

  /** Crée une room, place le créateur au seat 0, renvoie le code. */
  createRoom(socket: Socket, options?: unknown): string {
    const code = this.newCode();
    const room = new Room(code);
    room.manager = this;
    room.options = sanitizeOptions(options);
    room.seats = [
      { socketId: socket.id, ready: false },
      null, null, null, null, null, null, null,
    ];
    this.rooms.set(code, room);
    socket.data.roomCode = code;
    socket.data.seat = 0;
    socket.join(code);
    return code;
  }

  /** Rejoint une room, renvoie le siège + vue ou erreur. */
  joinRoom(
    socket: Socket,
    roomCode: string,
  ): { seat: number; view: GameView } | { error: string } {
    const room = this.rooms.get(roomCode);
    if (!room) return { error: 'Room introuvable' };
    if (room.state !== null) return { error: 'Partie déjà commencée' };
    const freeSeat = room.seats.findIndex((s) => s === null);
    if (freeSeat === -1) return { error: 'Room pleine' };
    room.seats[freeSeat] = { socketId: socket.id, ready: false };
    socket.data.roomCode = roomCode;
    socket.data.seat = freeSeat;
    socket.join(roomCode);
    return { seat: freeSeat, view: viewFor(this.emptyState(room), freeSeat) };
  }

  /** Marque un joueur prêt / pas prêt. */
  setReady(socket: Socket, ready: boolean): void {
    const { roomCode, seat } = socket.data ?? {};
    const room = this.rooms.get(roomCode);
    if (!room || seat === undefined) return;
    if (room.seats[seat]) room.seats[seat]!.ready = ready;
  }

  /** Démarre la partie si 2+ joueurs tous prêts. Renvoie la vue initiale. */
  startIfReady(roomCode: string): GameView | null {
    const room = this.rooms.get(roomCode);
    if (!room || room.state !== null) return null;
    const players = room.seats.filter((s) => s !== null);
    if (players.length < 2) return null;
    if (!players.every((s) => s!.ready)) return null;
    const playerCount = players.length;
    const seed = `${roomCode}-${this.seedCounter()}`;
    room.state = createGame(
      { playerCount, options: room.options, seed },
      createSeededRng(hashSeed(seed)),
    );
    this.startTurnTimer(room);
    return viewFor(room.state, 0);
  }

  /** Gère un pose : valide + tempo + applique. Renvoie le step moteur. */
  handlePose(socket: Socket): GameStep | null {
    const room = this.rooms.get(socket.data?.roomCode);
    if (!room || !room.state) return null;
    const seat: number | undefined = socket.data?.seat;
    if (seat === undefined) return null;
    // Tempo anti-spam.
    if (room.now() - room.lastPoseAt < TEMPO_MIN_MS) return null;
    room.lastPoseAt = room.now();
    return this.apply(room, (st, rng) =>
      applyAction(st, { type: 'pose' }, rng, seat),
    );
  }

  /**
   * Gère un slap : horodate à la réception, arbitre (premier arrivé gagne),
   * calcule le retard de chaque tappeur, applique.
   *
   * - En phase `tap-window` : le premier tap résout la fenêtre immédiatement.
   *   Les taps suivants arrivent hors fenêtre et sont traités comme trop tard
   *   (cas 2 du moteur) ou faux tap.
   * - Hors `tap-window` : on applique directement (trop tard / faux tap).
   */
  handleSlap(socket: Socket, _clientRetard?: readonly number[]): GameStep | null {
    const room = this.rooms.get(socket.data?.roomCode);
    if (!room || !room.state) return null;
    const seat: number | undefined = socket.data?.seat;
    if (seat === undefined) return null;

    const receivedAt = room.now();

    if (room.state.phase === 'tap-window') {
      room.pendingTaps.push({ seat, receivedAt });
      // Premier arrivé gagne : on résout dès le premier tap.
      if (room.pendingTaps.length === 1) {
        this.resolveTaps(room);
      }
      return this.lastStep(room);
    }

    // Hors fenêtre : tap trop tard ou faux tap — retard mesuré depuis
    // l'ouverture de la fenêtre (ou 0 si pas de fenêtre récente).
    const retard = this.retardArray(room, seat, receivedAt);
    return this.apply(room, (st, rng) =>
      applyAction(st, { type: 'slap', retard }, rng, seat),
    );
  }

  /** Gère un forfait. */
  handleForfait(socket: Socket): GameStep | null {
    const room = this.rooms.get(socket.data?.roomCode);
    if (!room || !room.state) return null;
    const seat: number | undefined = socket.data?.seat;
    if (seat === undefined) return null;
    return this.apply(room, (st, rng) =>
      applyAction(st, { type: 'forfait', seat }, rng),
    );
  }

  /** Gère un rematch (M3) : recrée une partie dans la même room si 'over'. */
  handleRematch(
    socket: Socket,
    options?: unknown,
  ): GameView | { error: string } {
    const room = this.rooms.get(socket.data?.roomCode);
    if (!room) return { error: 'Room introuvable' };
    if (room.state?.phase !== 'over') return { error: 'Partie non terminée' };
    if (options) room.options = sanitizeOptions(options);
    const playerCount = room.activeCount;
    if (playerCount < 2) return { error: 'Pas assez de joueurs' };
    const seed = `${room.code}-${this.seedCounter()}`;
    room.state = createGame(
      { playerCount, options: room.options, seed },
      createSeededRng(hashSeed(seed)),
    );
    room.pendingTaps = [];
    room.tapWindowOpenAt = null;
    room.lastPoseAt = 0;
    this.clearTimers(room);
    this.startTurnTimer(room);
    return viewFor(room.state, socket.data?.seat ?? 0);
  }

  /** Gère la déconnexion / leave volontaire. */
  handleLeave(socket: Socket): void {
    const { roomCode, seat } = socket.data ?? {};
    const room = this.rooms.get(roomCode);
    if (!room) return;
    if (seat !== undefined) room.seats[seat] = null;
    socket.leave(roomCode);
    if (room.activeCount === 0) {
      this.clearTimers(room);
      this.rooms.delete(roomCode);
    }
  }

  /** Pour les tests : récupère l'état d'une room. */
  getRoom(roomCode: string): Room | undefined {
    return this.rooms.get(roomCode);
  }

  // --- Internes ---

  /** Compteur de seeds monotone (évite deux parties identiques). */
  private seedCounter(): number {
    return Date.now();
  }

  /** État "vide" projetable avant le start (options + places libres). */
  private emptyState(room: Room): GameState {
    return {
      options: room.options,
      playerCount: Math.max(2, room.activeCount),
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

  /** Dernier step appliqué (pour que handleSlap renvoie le résultat de resolveTaps). */
  private lastStep(room: Room): GameStep | null {
    return room.state
      ? { state: room.state, events: this.lastEvents.get(room) ?? [] }
      : null;
  }

  /**
   * Applique un step moteur : met à jour room.state, gère les transitions de
   * phase (timers) et stocke les events pour le retour. NE diffuse PAS — c'est
   * le rôle de `app.ts` (qui reçoit le step).
   */
  private apply(
    room: Room,
    fn: (state: GameState, rng: Rng) => GameStep,
  ): GameStep | null {
    if (!room.state) return null;
    try {
      const step = fn(room.state, this.rng(room));
      room.state = step.state;
      this.lastEvents.set(room, step.events);
      this.handlePhaseTransition(room);
      this.onStep?.(room, step);
      return step;
    } catch (e) {
      if (e instanceof IllegalActionError) {
        // Action illégale : on l'ignore (client désynchronisé) sans casser la room.
        return null;
      }
      throw e;
    }
  }

  /** Résout la fenêtre de tap : premier arrivé gagne, retard calculé. */
  private resolveTaps(room: Room): void {
    if (!room.state) return;
    const taps = room.pendingTaps;
    if (taps.length === 0) return;
    // Premier arrivé gagne (tri stable sur receivedAt).
    taps.sort((a, b) => a.receivedAt - b.receivedAt);
    const winner = taps[0]!;
    const firstAt = winner.receivedAt;
    // Retard de chaque tappeur (0 pour le gagnant, >0 pour les retardataires).
    const retard = new Array(room.state.playerCount).fill(0);
    for (const tap of taps) {
      retard[tap.seat] = tap.receivedAt - firstAt;
    }
    room.pendingTaps = [];
    if (room.tapWindowTimer) {
      clearTimeout(room.tapWindowTimer);
      room.tapWindowTimer = null;
    }
    this.apply(room, (st, rng) =>
      applyAction(st, { type: 'slap', retard }, rng, winner.seat),
    );
  }

  /** Retard pour un tap hors fenêtre (trop tard). Mesuré depuis l'ouverture. */
  private retardArray(room: Room, seat: number, receivedAt: number): number[] {
    const base = new Array(room.state?.playerCount ?? 0).fill(0);
    if (room.tapWindowOpenAt !== null) {
      base[seat] = receivedAt - room.tapWindowOpenAt;
    }
    return base;
  }

  /** Gère les transitions de phase : démarre/arrête les timers. */
  private handlePhaseTransition(room: Room): void {
    if (!room.state) return;
    const phase = room.state.phase;
    // Arrêter les timers de la phase précédente.
    if (phase !== 'pose' && room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (phase !== 'tap-window' && room.tapWindowTimer) {
      clearTimeout(room.tapWindowTimer);
      room.tapWindowTimer = null;
    }
    if (phase !== 'defi' && room.defiTimer) {
      clearTimeout(room.defiTimer);
      room.defiTimer = null;
    }

    if (phase === 'tap-window') {
      room.openTapWindow();
    } else if (phase === 'defi') {
      room.defiTimer = setTimeout(
        () => this.onDefiTimeout(room),
        DEFI_TIMEOUT_MS,
      );
    } else if (phase === 'pose') {
      this.startTurnTimer(room);
    }
  }

  /** Démarre le timer de tour (pose auto si pas de pose). */
  private startTurnTimer(room: Room): void {
    if (!room.state || room.state.phase !== 'pose') return;
    room.turnTimer = setTimeout(
      () => this.onTurnTimeout(room),
      TURN_TIMEOUT_MS,
    );
  }

  /** Timeout de tour : pose automatique. */
  onTapWindowTimeout(room: Room): void {
    if (!room.state) return;
    room.tapWindowTimer = null;
    if (room.pendingTaps.length > 0) {
      this.resolveTaps(room);
    } else {
      // Personne n'a tapé : on reprend la pose (tour automatique).
      this.apply(room, (st, rng) => applyAction(st, { type: 'timeout-pose' }, rng));
    }
  }

  /** Timeout de tour : pose automatique. */
  private onTurnTimeout(room: Room): void {
    if (!room.state) return;
    room.turnTimer = null;
    this.apply(room, (st, rng) => applyAction(st, { type: 'timeout-pose' }, rng));
  }

  /** Timeout de défi : le challenger ramasse. */
  private onDefiTimeout(room: Room): void {
    if (!room.state) return;
    room.defiTimer = null;
    this.apply(room, (st, rng) => applyAction(st, { type: 'timeout-defi' }, rng));
  }

  /** Rng déterministe par room + actionCount (reproductibilité). */
  private rng(room: Room): Rng {
    return createSeededRng(
      hashSeed(room.code + ':' + String(room.state?.actionCount ?? 0)),
    );
  }

  /** Arrête tous les timers d'une room. */
  private clearTimers(room: Room): void {
    if (room.tapWindowTimer) {
      clearTimeout(room.tapWindowTimer);
      room.tapWindowTimer = null;
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.defiTimer) {
      clearTimeout(room.defiTimer);
      room.defiTimer = null;
    }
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
