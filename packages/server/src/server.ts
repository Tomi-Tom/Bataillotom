/**
 * Le salon sur un serveur HTTP Node : `/ws` pour le canal, `/health` pour la
 * santé.
 *
 * Sert au développement (Vite relaie `/ws` jusqu'ici) et aux essais de bout en
 * bout. En production, c'est le Worker qui tient ce rôle, avec la même façade
 * (`ChannelIO`) et le même câblage (`attachGame`) : le protocole est identique.
 *
 * Le serveur retourné n'écoute pas : c'est `index.ts` qui appelle `.listen()`.
 */

import { createServer, type Server as HttpServer } from 'node:http';

import { CHANNEL_PATH } from '@bataillotom/engine';

import { attachGame } from './app.js';
import { ChannelIO } from './channel-io.js';
import type { MinimalIO } from './io.js';
import { mountChannel } from './ws-node.js';

export function createBataillotomServer(): HttpServer {
  const httpServer = createServer((request, response) => {
    if (request.url === '/health') {
      response.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(`Rien ici. Le salon écoute sur ${CHANNEL_PATH}.`);
  });

  const channel = new ChannelIO();
  attachGame(channel as unknown as MinimalIO);
  mountChannel(httpServer, channel);
  return httpServer;
}
