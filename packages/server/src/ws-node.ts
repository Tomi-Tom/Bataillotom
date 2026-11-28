/**
 * Le canal natif, monté sur un serveur HTTP Node.
 *
 * Le pendant Node de ce que le Worker fait avec `WebSocketPair` : la façade
 * et le canal client sont les mêmes des deux côtés.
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
 * On n'accepte la bascule que sur notre chemin — et ce chemin est une
 * constante partagée, jamais un réglage : un chemin a déjà été écrasé une fois
 * par une variable d'environnement, et la production est tombée.
 */
export function mountChannel(httpServer: HttpServer, io: ChannelIO): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });

  httpServer.on('upgrade', (request, socket, head) => {
    const url = request.url ?? '';
    if (!url.startsWith(CHANNEL_PATH)) {
      socket.destroy();
      return;
    }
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
