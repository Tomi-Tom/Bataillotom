import { createServer, type Server as HttpServer } from 'node:http';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@bataillotom/engine';
import { attachGame } from './app.js';

/**
 * Fabrique le serveur Bataillotom standalone (HTTP + Socket.IO) selon spec 5.1 :
 *
 * - Applique `maxHttpBufferSize: 16 * 1024` (limite la taille des messages
 *   Socket.IO — garde spec explicite).
 * - Sert le client buildé (`packages/client/dist`) en static si présent, pour
 *   un déploiement monolithique (un seul port). En dev, le client tourne sur
 *   son propre port Vite — le dist n'est pas servi.
 * - Branche `attachGame` (RoomManager + diffusion).
 *
 * Le serveur retourné n'écoute pas : c'est `index.ts` qui appelle `.listen()`.
 * Sur Vercel, ce même serveur est exporté par `api/socket.ts` et la plateforme
 * gère l'écoute — d'où la déduction du path selon l'environnement.
 */
export function createBataillotomServer(): HttpServer {
  const app = express();
  const httpServer = createServer(app);
  // Sur Vercel, la fonction vit à /api/socket et le client vise ce préfixe ;
  // en standalone, le canal par défaut est /socket.io. SOCKET_PATH reste un
  // échappatoire explicite pour forcer l'un ou l'autre.
  const socketPath = process.env.SOCKET_PATH ?? (process.env.VERCEL ? '/api/socket' : '/socket.io');
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: { origin: process.env.CLIENT_ORIGIN ?? '*', methods: ['GET', 'POST'] },
    // Garde spec 5.1 : limite la taille des messages Socket.IO à 16 Ko.
    maxHttpBufferSize: 16 * 1024,
    path: socketPath,
    // Vercel arrive en trailing slash par défaut ; on l'ôte pour coller au
    // path exact et éviter un 404 sur le handshake polling.
    addTrailingSlash: false,
  });
  attachGame(io);

  // Sert le client buildé en standalone (si le dossier dist existe).
  const clientDist = findClientDist();
  if (clientDist) {
    app.use(express.static(clientDist));
    // SPA fallback : toute route non matchée renvoie index.html.
    // Express 5 (path-to-regexp 8+) ne supporte plus la wildcard `'*'` ; on
    // utilise un middleware final plutôt qu'une route wildcard.
    app.use((_req, res) => {
      res.sendFile(join(clientDist, 'index.html'));
    });
  }

  return httpServer;
}

/**
 * Localise `packages/client/dist` depuis ce fichier (compilé ou source).
 *
 * En prod (tsx depuis src), `import.meta.url` pointe vers
 * `packages/server/src/server.ts` → `../../client/dist`.
 * En build (tsc → dist), selon la config, le layout peut différer — on teste
 * plusieurs candidats.
 */
function findClientDist(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    // Depuis packages/server/src/ (tsx dev, ou dist plaqué sur src).
    join(here, '..', '..', 'client', 'dist'),
    // Depuis packages/server/dist/ (build compilé à côté).
    join(here, '..', '..', 'packages', 'client', 'dist'),
    // Au cas où le serveur tourne depuis la racine du monorepo.
    join(here, '..', 'packages', 'client', 'dist'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}
