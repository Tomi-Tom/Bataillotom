import type { Server, Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  GameEvent,
  GameView,
  GameState,
} from '@bataillotom/engine';
import { viewFor } from '@bataillotom/engine';
import { RoomManager, Room } from './rooms.js';

/**
 * Branche le RoomManager sur Socket.IO et diffuse les vues + events aux clients.
 *
 * Le serveur est l'autorité : il reçoit les actions, arbitre, et pousse l'état.
 * Le client est muet — il envoie des actions, reçoit des vues + events.
 *
 * Diffusion :
 * - `room:state` (vue par siège + états prêts) à chaque join/leave/ready/start.
 * - `game:event` (event précis + vue à jour) à chaque mutation d'état (action
 *   joueur OU timeout via le hook `RoomManager.onStep`).
 * - `room:leave` quand un siège quitte.
 * - `game:over` quand la partie se termine (vue finale).
 */
export function attachGame(
  io: Server<ClientToServerEvents, ServerToClientEvents>,
): void {
  const mgr = new RoomManager();

  // Hook de diffusion : appelé après chaque mutation (action OU timeout).
  mgr.onStep = (room, step) => {
    broadcastStep(room, step);
  };

  io.on('connection', (socket) => {
    socket.on('room:join', (payload, ack) => {
      // roomCode vide → créer une room ; sinon rejoindre.
      if (!payload.roomCode) {
        const code = mgr.createRoom(socket, payload.options);
        const room = mgr.getRoom(code)!;
        const view = viewFor(room.state ?? emptyState(room), socket.data.seat);
        // Le créateur (seat 0) n'a pas saisi de code : on le renvoie dans le
        // ack pour qu'il puisse l'afficher et le partager aux autres joueurs.
        ack({ ok: true, code, seat: 0, view });
        broadcastRoomState(code);
        return;
      }
      const res = mgr.joinRoom(socket, payload.roomCode);
      if ('error' in res) {
        ack({ ok: false, error: res.error });
        return;
      }
      // Le joiner a saisi le code, mais on le renvoie quand même pour uniformité
      // (le store mémorise le code depuis le ack, source unique de vérité).
      ack({ ok: true, code: payload.roomCode, seat: res.seat, view: res.view });
      broadcastRoomState(payload.roomCode);
    });

    socket.on('room:ready', (payload) => {
      mgr.setReady(socket, payload.ready);
      const code: string | undefined = socket.data?.roomCode;
      if (!code) return;
      broadcastRoomState(code);
      // Tentative de démarrage automatique quand tous prêts.
      const view = mgr.startIfReady(code);
      if (view) {
        // Diffusion du start : room:state déjà émis ci-dessus ; on diffuse en
        // plus les vues initiales via game:event (event neutre) pour que chaque
        // client reçoive sa vue de départ.
        const room = mgr.getRoom(code);
        if (room?.state) {
          broadcastStep(room, { state: room.state, events: [] });
        }
      }
    });

    socket.on('game:pose', () => {
      // Pas d'ack : le résultat arrive via game:event (broadcast via onStep).
      mgr.handlePose(socket);
    });

    socket.on('game:slap', (payload, ack) => {
      const seat: number | undefined = socket.data?.seat;
      const step = mgr.handleSlap(socket, payload?.retard);
      // Si rien n'a été appliqué (fenêtre pas ouverte, déjà résolu…), on ack
      // sans info — le client attendra le game:event suivant.
      if (!step || seat === undefined) {
        ack({ ok: true });
        return;
      }
      // Ressenti instantané : le client sait immédiatement s'il a gagné et son
      // retard, avant le game:event (feature signature : « +127 ms » au tap).
      const won = step.state.slapWinner === seat;
      const retard = step.state.retard[seat] ?? 0;
      ack({ ok: true, won, retard });
    });

    socket.on('room:leave', () => {
      const code: string | undefined = socket.data?.roomCode;
      const seat: number | undefined = socket.data?.seat;
      mgr.handleLeave(socket);
      if (code) {
        broadcastLeave(code, seat ?? -1);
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
      if (code) {
        const room = mgr.getRoom(code);
        if (room?.state) {
          broadcastStep(room, { state: room.state, events: [] });
        }
      }
    });

    socket.on('disconnect', () => {
      const code: string | undefined = socket.data?.roomCode;
      const seat: number | undefined = socket.data?.seat;
      mgr.handleLeave(socket);
      if (code) {
        broadcastLeave(code, seat ?? -1);
        broadcastRoomState(code);
      }
    });
  });

  // --- Diffusion (closures capturant io + mgr) ---

  /** Émet room:state à chaque siège occupé (vue par siège + ready + code). */
  function broadcastRoomState(code: string): void {
    const room = mgr.getRoom(code);
    if (!room) return;
    const ready = room.seats.map((s) => s?.ready ?? false);
    for (let seat = 0; seat < room.seats.length; seat++) {
      const s = room.seats[seat];
      if (!s) continue;
      const view = room.state ? viewFor(room.state, seat) : viewFor(emptyState(room), seat);
      // `code` dans le payload pour que le créateur (seat 0) le reçoive même
      // sans l'avoir saisi (source unique côté client = le serveur).
      io.to(s.socketId).emit('room:state', { code, view, ready });
    }
  }

  /**
   * Émet chaque event du step + la vue à jour à chaque siège. La diffusion des
   * events précis (card-placed, slap-resolved…) plutôt qu'un sync générique
   * permet au client de réagir individuellement (animations, retards).
   */
  function broadcastStep(room: Room, step: { state: GameState; events: GameEvent[] }): void {
    const gameOver = step.state.phase === 'over';
    for (let seat = 0; seat < room.seats.length; seat++) {
      const s = room.seats[seat];
      if (!s) continue;
      const view = viewFor(step.state, seat);
      for (const event of step.events) {
        io.to(s.socketId).emit('game:event', { event, view });
      }
      if (gameOver && step.events.some((e) => e.type === 'game-over')) {
        io.to(s.socketId).emit('game:over', { view });
      }
    }
  }

  /** Notifie la room qu'un siège a quitté. */
  function broadcastLeave(code: string, seat: number): void {
    const room = mgr.getRoom(code);
    if (!room) return;
    for (let i = 0; i < room.seats.length; i++) {
      const s = room.seats[i];
      if (!s) continue;
      io.to(s.socketId).emit('room:leave', { seat });
    }
  }
}

/**
 * Détermine le siège à l'origine d'un event (pour filtrage/routage côté client).
 * Utilité : un client peut ignorer ses propres retards d'animation. Retourne
 * -1 si l'event n'a pas d'origine unique claire.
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

/** État "vide" projetable avant le start. */
function emptyState(room: Room): GameState {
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
