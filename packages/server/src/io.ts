/**
 * Le serveur et la connexion, tels que le câblage du jeu les voit.
 *
 * La petite part d'une API de type Socket.IO que `attachGame` et le
 * `RoomManager` utilisent réellement : `on('connection')`, `to(cible).emit(…)`,
 * et sur la connexion `on`, `join`, `leave` et le sac `data`. `ChannelIO` la
 * pose sur le canal natif, aussi bien sous Node que dans le Durable Object.
 */

import type { ClientToServerEvents, ServerToClientEvents } from '@bataillotom/engine';

/** Ce que le client peut envoyer, plus la coupure. */
type Listeners = ClientToServerEvents & { disconnect: () => void };

type Emit = <E extends keyof ServerToClientEvents>(
  event: E,
  ...args: Parameters<ServerToClientEvents[E]>
) => void;

/** Une connexion, du point de vue du câblage. */
export interface GameSocket {
  readonly id: string;
  /**
   * Le sac du gestionnaire : code de table et siège. `RoomManager` s'en sert
   * pour retrouver la table d'une action.
   */
  data: { roomCode?: string; seat?: number };
  on: <E extends keyof Listeners>(event: E, handler: Listeners[E]) => void;
  join: (room: string) => void;
  leave: (room: string) => void;
}

/** Le serveur, du point de vue du câblage. */
export interface MinimalIO {
  on: (event: 'connection', handler: (socket: GameSocket) => void) => void;
  to: (target: string) => { emit: Emit };
}
