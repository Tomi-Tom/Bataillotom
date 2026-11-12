import type { Server, Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  BotLevel,
  GameEvent,
  GameState,
} from '@bataillotom/engine';
import { RECONNECT_GRACE_MS } from '@bataillotom/engine';
import { narrate, viewFor } from '@bataillotom/engine';
import { RoomManager, Room } from './rooms.js';

/**
 * Le serveur, tel que ce câblage le voit.
 *
 * On garde les types de Socket.IO, en **import de type seulement** : ils sont
 * effacés à la compilation, donc rien de Socket.IO n'atteint le Worker et son
 * poids ne s'y invite pas. La façade posée sur le canal natif se présente sous
 * ce type par un cast — elle en implémente la petite part réellement utilisée :
 * `on('connection')`, `to(cible).emit(…)`, et sur la socket `on`, `emit`,
 * `join`, `leave`, `data`.
 */
export type MinimalIO = Server<ClientToServerEvents, ServerToClientEvents>;

/**
 * Branche le RoomManager sur Socket.IO et diffuse les vues + events aux clients.
 *
 * Le serveur est l'autorité : il reçoit les actions, arbitre, et pousse l'état.
 * Le client est muet — il envoie des intentions, reçoit des vues + events.
 *
 * Diffusion :
 * - `room:state` : état complet de la table (vue du destinataire, occupation
 *   par siège, temps du serveur). Émis à chaque changement de salon **et à
 *   chaque pas de partie qui ne produit aucun évènement** — le démarrage et la
 *   revanche en produisent zéro, et ne parvenaient donc à personne.
 * - `game:event` : un évènement + la vue à jour, à chaque mutation d'état.
 * - `room:leave` quand un siège quitte, `game:over` en fin de partie,
 *   `notice` pour tout refus qui n'a pas d'accusé pour se plaindre.
 *
 * Toutes les charges utiles d'état portent `serverNow` et l'échéance armée :
 * sans elles le client ne peut afficher ni la fenêtre de tap, ni le décompte
 * de tour, ni celui de défi.
 */
export function attachGame(
  io: Server<ClientToServerEvents, ServerToClientEvents>,
): RoomManager {
  const mgr = new RoomManager();

  mgr.onStep = (room, step, before) => {
    broadcastStep(room, step, before);
  };
  // Changement sans pas de jeu (salon, absence, robot) : on repousse l'état.
  mgr.onSync = (room) => {
    broadcastRoomState(room.code);
  };
  mgr.onNotice = (room, seat, message, tone) => {
    if (seat === null) {
      for (const entry of room.seats) {
        if (entry?.socketId) io.to(entry.socketId).emit('notice', { message, tone });
      }
      return;
    }
    const target = room.seats[seat]?.socketId;
    if (target) io.to(target).emit('notice', { message, tone });
  };

  // Verdict officiel d'un tap : toute la table le reçoit, le client n'a plus
  // rien à deviner (qui a gagné, qui est doublé et de combien, qui a brûlé).
  mgr.onVerdict = (room, verdict) => {
    const serverNow = Date.now();
    for (const entry of room.seats) {
      if (entry?.socketId) io.to(entry.socketId).emit('game:verdict', { verdict, serverNow });
    }
  };

  io.on('connection', (socket) => {
    socket.on('room:join', (payload, ack) => {
      // roomCode vide → créer une table ; sinon rejoindre (ou reprendre).
      if (!payload.roomCode) {
        const code = mgr.createRoom(socket, payload.options, payload.name);
        const room = mgr.getRoom(code)!;
        const view = mgr.lobbyView(room, 0);
        // Le créateur (seat 0) n'a pas saisi de code : on le renvoie dans le
        // ack pour qu'il puisse l'afficher et le partager. Le `token` est son
        // secret de reprise : c'est lui qui rendra le siège après un F5.
        ack({ ok: true, code, seat: 0, view, token: mgr.seatToken(code, 0) ?? '' });
        broadcastRoomState(code);
        return;
      }
      const code = String(payload.roomCode).toUpperCase();
      const res = mgr.joinRoom(socket, code, payload.name, payload.token);
      if ('error' in res) {
        ack({ ok: false, error: res.error });
        return;
      }
      ack({ ok: true, code, seat: res.seat, view: res.view, token: res.token });
      broadcastRoomState(code);
      // Une reprise en pleine partie doit repartir sur l'état courant, pas sur
      // le prochain évènement : `room:state` ci-dessus porte déjà la vue.
    });

    socket.on('room:ready', (payload) => {
      mgr.setReady(socket, payload.ready);
      const code: string | undefined = socket.data?.roomCode;
      if (!code) return;
      broadcastRoomState(code);
      // Démarrage automatique quand tout le monde est prêt.
      const view = mgr.startIfReady(code);
      if (view) {
        // Le démarrage ne produit aucun évènement moteur : c'est `room:state`
        // qui porte la vue initiale à chaque siège. Sans ça, la table restait
        // sur « la partie va démarrer… » jusqu'à une pose d'office.
        broadcastRoomState(code);
      }
    });

    socket.on('room:add-bot', (payload, ack) => {
      const res = mgr.addBot(socket, sanitizeLevel(payload?.level));
      if ('error' in res) {
        ack({ ok: false, error: res.error });
        return;
      }
      ack({ ok: true, seat: res.seat });
      // Un robot est prêt d'office : s'il complétait la table, la partie part
      // sans qu'on ait à recocher « je suis prêt ».
      const code: string | undefined = socket.data?.roomCode;
      if (code && mgr.startIfReady(code)) broadcastRoomState(code);
    });

    socket.on('room:remove-bot', (payload, ack) => {
      const res = mgr.removeBot(socket, Number(payload?.seat));
      if ('error' in res) {
        ack({ ok: false, error: res.error });
        return;
      }
      ack({ ok: true });
    });

    socket.on('game:pose', () => {
      // Pas d'ack : le résultat arrive via game:event (broadcast via onStep).
      mgr.handlePose(socket);
    });

    socket.on('game:slap', (payload, ack) => {
      // L'accusé est confié au manager : dans une fenêtre ouverte il est retenu
      // le temps de l'arbitrage, puis rendu avec l'écart RÉEL au gagnant.
      mgr.handleSlap(socket, payload, ack);
    });

    // Horloge et battement de cœur : le client y apprend l'heure du serveur
    // (pour dater ses taps) et y signale son aller-retour (qui borne la
    // compensation de son siège).
    socket.on('clock:sync', (payload, ack) => {
      const c = typeof payload?.c === 'number' && Number.isFinite(payload.c) ? payload.c : 0;
      mgr.noteRtt(socket, payload?.r);
      ack({ ok: true, c, s: Date.now() });
    });

    socket.on('room:leave', () => {
      const code: string | undefined = socket.data?.roomCode;
      const seat = mgr.handleLeave(socket);
      if (code && seat !== null) {
        broadcastLeave(code, seat);
        broadcastRoomState(code);
      }
    });

    socket.on('room:rematch', (payload, ack) => {
      const res = mgr.handleRematch(socket, payload?.options);
      if ('error' in res) {
        ack({ ok: false, error: res.error });
        return;
      }
      ack({ ok: true, view: res });
      const code: string | undefined = socket.data?.roomCode;
      // La revanche ne produit aucun évènement non plus : sans cette diffusion,
      // seul le demandeur quittait l'écran de fin.
      if (code) broadcastRoomState(code);
    });

    socket.on('disconnect', () => {
      const code: string | undefined = socket.data?.roomCode;
      const seat = mgr.handleDisconnect(socket);
      if (code && seat !== null) {
        broadcastRoomState(code);
      }
    });
  });

  // --- Diffusion (closures capturant io + mgr) ---

  /** Émet room:state à chaque siège connecté (vue par siège + occupation). */
  function broadcastRoomState(code: string): void {
    const room = mgr.getRoom(code);
    if (!room) return;
    const ready = room.seats.map((s) => s?.ready ?? false);
    const seats = room.seatInfos();
    const serverNow = Date.now();
    const deadline = room.deadline();
    for (let seat = 0; seat < room.seats.length; seat++) {
      const s = room.seats[seat];
      if (!s?.socketId) continue;
      io.to(s.socketId).emit('room:state', {
        code,
        // Le siège du destinataire : c'est ainsi qu'un client retrouve sa place
        // après une reprise, ou après un recalage des sièges au salon.
        seat,
        view: mgr.lobbyView(room, seat),
        ready,
        seats,
        serverNow,
        deadline,
        reconnectGraceMs: RECONNECT_GRACE_MS,
      });
    }
  }

  /**
   * Émet chaque évènement du pas + la vue à jour à chaque siège.
   *
   * Un pas **sans évènement** existe (démarrage, revanche, reprise) : il est
   * diffusé comme un `room:state`, sans quoi il ne sortait pas du serveur —
   * c'était le bug qui forçait le client à sonder l'état en boucle.
   */
  function broadcastStep(room: Room, step: { state: GameState; events: GameEvent[] }, before: GameState): void {
    if (step.events.length === 0) {
      broadcastRoomState(room.code);
      return;
    }
    const gameOver = step.state.phase === 'over';
    const serverNow = Date.now();
    const deadline = room.deadline();
    // Chaque événement porte l'état du tas à SON moment et sa place dans le
    // récit : la vue, elle, est l'état final (tas déjà vide après un défi
    // perdu). Sans ces temps, le client ne pouvait pas montrer la dernière
    // carte d'un défi perdu (audit de la table, constat 1).
    const beats = narrate(before, step.events);
    for (let seat = 0; seat < room.seats.length; seat++) {
      const s = room.seats[seat];
      if (!s?.socketId) continue;
      const view = viewFor(step.state, seat);
      step.events.forEach((event, index) => {
        io.to(s.socketId!).emit('game:event', { event, view, serverNow, deadline, beat: beats[index]! });
      });
      if (gameOver && step.events.some((e) => e.type === 'game-over')) {
        io.to(s.socketId).emit('game:over', { view, serverNow, deadline });
      }
    }
  }

  /** Notifie la table qu'un siège a quitté. */
  function broadcastLeave(code: string, seat: number): void {
    const room = mgr.getRoom(code);
    if (!room) return;
    for (const s of room.seats) {
      if (s?.socketId) io.to(s.socketId).emit('room:leave', { seat });
    }
  }

  // Rendu pour les tests d'intégration, qui ont besoin de forcer un état de
  // partie (une fenêtre de tap ne se provoque pas à la demande par le fil).
  return mgr;
}

/** Le niveau d'un robot vient du réseau : on n'accepte que les trois connus. */
function sanitizeLevel(raw: unknown): BotLevel | undefined {
  return raw === 'debonnaire' || raw === 'correct' || raw === 'sale' ? raw : undefined;
}

/**
 * Détermine le siège à l'origine d'un event (pour filtrage/routage côté client).
 * Retourne -1 si l'event n'a pas d'origine unique claire.
 */
export function originOf(event: GameEvent): number {
  switch (event.type) {
    case 'card-placed':
      return event.seat;
    case 'trigger-revealed':
      return -1; // global
    case 'slap-resolved':
      return event.winner;
    case 'false-slap':
      return event.seat;
    case 'defi-started':
      return event.challenger;
    case 'defi-relayed':
      return event.newChallenger;
    case 'defi-failed':
      return event.winner;
    case 'pile-won':
      return event.winner;
    case 'slap-in':
      return event.seat;
    case 'player-eliminated':
      return event.seat;
    case 'game-over':
      return event.winner;
    case 'turn-passed':
      return event.seat;
    default:
      return -1;
  }
}

/** Type d'un socket typé par le protocole (utilitaire pour les tests). */
export type GameServerSocket = Socket<ClientToServerEvents, ServerToClientEvents>;
