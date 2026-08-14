import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { attachGame } from './app.js';
import type { ClientToServerEvents, ServerToClientEvents } from '@bataillotom/engine';

const httpServer = createServer();
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: process.env.CLIENT_ORIGIN ?? '*',
    methods: ['GET', 'POST'],
  },
  // Path configurable (Vercel attend /api/socket — voir api/socket.ts).
  path: process.env.SOCKET_PATH ?? '/socket.io',
});

attachGame(io);

const port = Number(process.env.PORT ?? 3005);
httpServer.listen(port, () => {
  console.log(`Bataillotom serveur sur le port ${port}`);
});
