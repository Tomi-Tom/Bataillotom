/**
 * Le canal natif, monté sur un serveur HTTP Node.
 *
 * Implémentation « ici et maintenant » du transport : elle sert à l'éprouver
 * contre le serveur existant, sans rien déployer et sans retirer Socket.IO, qui
 * continue de tourner à côté. Le jour où le salon déménage dans un Worker, seul
 * ce fichier est remplacé — la façade et le canal client ne bougent pas.
 */

import type { Server as HttpServer } from 'node:http';

import { WebSocketServer, type WebSocket } from 'ws';

import { CHANNEL_PATH, MAX_FRAME_BYTES } from '@bataillotom/engine';

import type { ChannelIO } from './channel-io.js';

/** L'origine d'un client. Derrière un proxy, l'en-tête de transfert. */
function clientAddress(headers: Record<string, unknown>, fallback: string): string {
  const forwarded = headers['x-forwarded-for'];
  const first =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : Array.isArray(forwarded)
        ? String(forwarded[0])
        : undefined;
  return (first ?? fallback).trim();
}

/**
 * Ouvre le canal natif sur le serveur donné.
 *
 * `noServer` plutôt qu'un port à soi : Socket.IO occupe déjà le même serveur
 * HTTP, et deux écouteurs sur la même bascule de protocole se marcheraient
 * dessus. On n'accepte donc la bascule que sur notre chemin — et ce chemin est
 * une constante partagée, jamais un réglage : celui de Socket.IO a déjà été
 * écrasé une fois par une variable d'environnement, et la production est tombée.
 */
export function mountChannel(httpServer: HttpServer, io: ChannelIO): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });

  httpServer.on('upgrade', (request, socket, head) => {
    const url = request.url ?? '';
    // Ne rien répondre aux autres chemins : Socket.IO écoute le sien, et une
    // réponse de notre part le priverait de sa connexion.
    if (!url.startsWith(CHANNEL_PATH)) return;
    wss.handleUpgrade(request, socket, head, (client) => {
      const headers = request.headers as unknown as Record<string, unknown>;
      attach(io, client, clientAddress(headers, request.socket.remoteAddress ?? ''), headers);
    });
  });
}

function attach(
  io: ChannelIO,
  client: WebSocket,
  address: string,
  headers: Record<string, unknown>,
): void {
  const session = io.attach(
    {
      send: (data) => {
        // Une socket qui se ferme pendant qu'on lui parle n'est pas une erreur.
        if (client.readyState === client.OPEN) client.send(data);
      },
      close: () => {
        client.close();
      },
    },
    address,
    headers,
  );

  client.on('message', (raw: unknown) => {
    try {
      session.receive(String(raw));
    } catch (error) {
      console.error('Message mal traité', error);
    }
  });

  client.on('close', () => {
    try {
      session.close();
    } catch (error) {
      console.error('Fermeture mal refermée', error);
    }
  });

  client.on('error', (error: Error) => {
    console.error('Canal en erreur', error.message);
  });
}
