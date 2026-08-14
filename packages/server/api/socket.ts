/**
 * Adaptateur Vercel Serverless Functions pour Socket.IO.
 *
 * Vercel ne fait pas tourner un serveur HTTP long-terme : il invoque des
 * fonctions à la demande. Le pattern standard réutilise l'instance Socket.IO
 * entre les invocations en la cachant sur `res.socket.server.io` — l'objet
 * `res.socket.server` persiste tant que le conteneur de la fonction vit.
 *
 * Caveat Vercel : les fonctions serverless sont éphémères (maxDuration borné).
 * Socket.IO long-polling fonctionne ; le transport websocket nécessite que le
 * conteneur reste chaud. En production, un client robuste retombe en polling.
 * Ce fichier n'est PAS typechecké par le build serveur (hors `src/`) : Vercel
 * le bundle au déploiement. Les types Vercel sont en `any` car `@vercel/node`
 * n'est pas en dépendance — c'est intentionnel (le runtime Vercel fournit les
 * types au build).
 */
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { attachGame } from '../src/app.js';
import type { ClientToServerEvents, ServerToClientEvents } from '@bataillotom/engine';

// Types Vercel minimaux (runtime @vercel/node non listé en deps).
type VercelRequest = any;
type VercelResponse = any;

const ioHandler = async (_req: VercelRequest, res: VercelResponse): Promise<void> => {
  // Réutilise l'instance Socket.IO entre les invocations (cache sur le serveur).
  if (!res.socket?.server?.io) {
    const httpServer = createServer();
    const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
      // Path cohérent avec le rewrite Vercel (/api/socket → cette fonction).
      path: '/api/socket',
      addTrailingSlash: false,
      // Garde spec 5.1 : limite la taille des messages Socket.IO à 16 Ko,
      // appliquée aussi en serverless.
      maxHttpBufferSize: 16 * 1024,
      cors: {
        origin: process.env.CLIENT_ORIGIN ?? '*',
        methods: ['GET', 'POST'],
      },
    });
    // Cache l'instance pour les invocations suivantes.
    res.socket.server.io = io;
    attachGame(io);
  }
  // Heartbeat : force la résolution de l'upgrade et garde le conteneur chaud.
  res.socket.server.io.emit('ping');
  res.status(200).end();
};

export default ioHandler;
