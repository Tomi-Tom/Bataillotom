/**
 * Bataillotom dans un Durable Object.
 *
 * Raison d'être : **supprimer le plafond de durée**, et faire vivre toutes les
 * tables au même endroit. Une connexion n'était bornée à trois cents secondes
 * que parce qu'elle vivait dans une invocation de fonction ; un Durable Object
 * n'en a pas. Et une fonction se duplique à la demande, ce qui éparpille les
 * tables entre des processus qui ne se voient pas ; un objet nommé est unique.
 *
 * Ce jeu-ci y gagne deux fois. C'est le seul de la collection où l'on frappe
 * l'écran : l'arbitre du tap horodate à la réception et publie des écarts réels
 * au millimètre — une coupure en pleine fenêtre y est plus brutale qu'ailleurs,
 * et un salon éparpillé sur plusieurs processus rendrait ces écarts faux.
 *
 * Un objet par jeu, pas un par table : le client se connecte **avant** de
 * savoir où il va, et un objet par salon imposerait de revoir tout le flux
 * d'accueil. L'objet étant monofilaire, aucune écriture ne s'y croise — ce dont
 * l'arbitrage du tap dépend entièrement.
 *
 * L'**hibernation** n'est pas activée : tant qu'une connexion est ouverte,
 * l'objet reste éveillé et sa durée est comptée. Le palier gratuit offre
 * ~28 heures d'objet éveillé par jour, ce qui couvre très largement le trafic
 * actuel. Elle serait de toute façon mal venue ici : les minuteries de tour, de
 * défi et de fenêtre de tap vivent en mémoire, et une table endormie au milieu
 * d'une fenêtre se réveillerait avec un arbitrage à rendre.
 */

import { CHANNEL_PATH } from '@bataillotom/engine';
import { attachGame, ChannelIO, type MinimalIO } from '@bataillotom/server';

import { Debit, FERMETURE_DEBIT, origineAdmise } from './porte.js';

export interface Env {
  SALON: DurableObjectNamespace;
  /** Les pages admises à ouvrir le canal (voir `porte.ts`). */
  ORIGINES?: string;
}

/** `idFromName` est déterministe : tout le monde atterrit au même endroit. */
const SINGLETON = 'salon';

export class Salon implements DurableObject {
  private readonly io = new ChannelIO();

  constructor() {
    attachGame(this.io as unknown as MinimalIO);
  }

  fetch(request: Request): Response {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Ce point d’entrée attend une connexion WebSocket', { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const session = this.io.attach(
      {
        send: (data) => {
          try {
            server.send(data);
          } catch {
            /* la fermeture suit, elle fera le ménage */
          }
        },
        close: () => {
          server.close();
        },
      },
      request.headers.get('CF-Connecting-IP') ?? '',
    );

    // Une connexion ne se termine qu'une fois, qu'on la coupe ou qu'elle parte.
    let fini = false;
    const bye = (): void => {
      if (fini) return;
      fini = true;
      session.close();
    };

    // Le seau de jetons de cette connexion (voir `porte.ts`).
    const debit = new Debit();
    server.addEventListener('message', (event: MessageEvent) => {
      if (fini) return;
      if (!debit.accepter()) {
        server.close(FERMETURE_DEBIT, 'debit');
        bye();
        return;
      }
      session.receive(String(event.data));
    });

    server.addEventListener('close', bye);
    server.addEventListener('error', bye);

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  fetch(request: Request, env: Env): Response | Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') return Response.json({ ok: true });
    // Le chemin du canal est une constante partagée, jamais un réglage : c'est
    // la garde qui manquait le jour où une variable d'environnement l'a écrasé.
    if (url.pathname !== CHANNEL_PATH) return new Response('Rien ici', { status: 404 });
    if (!origineAdmise(request.headers.get('Origin'), env.ORIGINES)) {
      return new Response('Origine refusée', { status: 403 });
    }

    return env.SALON.get(env.SALON.idFromName(SINGLETON)).fetch(request);
  },
};
