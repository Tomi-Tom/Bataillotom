/**
 * Connexion Socket.IO typée.
 *
 * En développement, Vite relaie `/socket.io` vers le serveur local (3005).
 * En production sur Vercel, le canal vit sous la route de la fonction
 * `/api/socket`, donc `VITE_SOCKET_PATH=/api/socket` est injecté au build
 * (voir `vercel.json`). Sans barre finale, l'adresse reste exactement celle
 * de la route hébergée ; et `websocket` seul, car le repli en long-polling
 * ne survit pas à un hébergement Serverless sans état partagé entre requêtes.
 */

import { io, type Socket } from 'socket.io-client';

import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@bataillotom/engine';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const SOCKET_PATH = import.meta.env.VITE_SOCKET_PATH ?? '/socket.io';

/** Socket singleton : une seule connexion pour toute la vie de l'app. */
export const socket: GameSocket = io({
  path: SOCKET_PATH,
  addTrailingSlash: false,
  autoConnect: true,
  transports: ['websocket'],
});

/**
 * Fabrique un socket neuf (pour les tests ou une réinit explicite).
 * L'app utilise le singleton `socket` ci-dessus.
 */
export function createSocket(): GameSocket {
  return io({
    path: SOCKET_PATH,
    addTrailingSlash: false,
    autoConnect: true,
    transports: ['websocket'],
  });
}
