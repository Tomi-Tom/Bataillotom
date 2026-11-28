/**
 * La connexion, et le seul endroit du client qui parle au serveur.
 *
 * Un WebSocket natif, enveloppé par le canal du moteur (accusés corrélés,
 * battement de cœur, horloge du serveur, reconnexion). Il vise :
 *
 * - **en production**, le Worker Cloudflare — `VITE_CHANNEL_URL`, posée au
 *   build par `vercel.json` : une seule instance pour tout le monde, et aucune
 *   connexion bornée dans le temps ;
 * - **en développement**, l'origine de la page : Vite relaie `/ws` jusqu'au
 *   salon local (`npm run dev`, port 3005).
 *
 * Le chemin est toujours {@link CHANNEL_PATH} : {@link channelUrlFrom} jette
 * tout chemin qu'on lui donnerait, parce qu'une variable d'environnement en
 * avait un jour écrasé un et fait tomber la production.
 */

import { setClockSource } from './serverClock.js';
import {
  Channel,
  channelUrlFrom,
  type ChannelAck,
  type ClientToServerEvents,
  type SlapPayload,
  type TapOutcome,
  type ServerToClientEvents,
  type SocketLike,
} from '@bataillotom/engine';

/** Adapte le `WebSocket` du navigateur à ce que le canal attend. */
function adapt(url: string): SocketLike {
  const raw = new WebSocket(url);
  const like: SocketLike = {
    send: (data) => {
      raw.send(data);
    },
    close: () => {
      raw.close();
    },
    onopen: null,
    onclose: null,
    onmessage: null,
    onerror: null,
  };
  raw.onopen = () => like.onopen?.();
  raw.onclose = () => like.onclose?.();
  raw.onerror = () => like.onerror?.();
  raw.onmessage = (event: MessageEvent) => {
    like.onmessage?.({ data: String(event.data) });
  };
  return like;
}

const configured = import.meta.env.VITE_CHANNEL_URL?.trim();
const channel = new Channel(() => adapt(channelUrlFrom(configured || globalThis.location.origin)));

// L'heure du serveur : le canal la tient lui-même, au rythme du battement.
setClockSource(() => channel.clock);

/** Ce que le serveur pousse, plus les deux évènements de la liaison. */
type Listeners = ServerToClientEvents & { connect: () => void; disconnect: () => void };

/** La surface que l'application écoute : typée par le protocole. */
export interface GameConnection {
  readonly connected: boolean;
  on: <E extends keyof Listeners>(event: E, handler: Listeners[E]) => void;
  off: <E extends keyof Listeners>(event: E, handler: Listeners[E]) => void;
}

export const socket: GameConnection = channel;

type Events = ClientToServerEvents;

/**
 * L'accusé d'un tap, tel qu'il arrive : complet depuis le serveur du tempo
 * partagé (`outcome`, `brule`, `reactionMs`), réduit à `won` et `retard` sur
 * un ancien serveur, vide (`{ ok: true }`) quand rien ne s'est passé.
 */
export interface SlapAck {
  readonly ok: true;
  readonly outcome?: TapOutcome;
  readonly won?: boolean;
  readonly retard?: number;
  readonly waitedMs?: number;
  readonly brule?: boolean;
  readonly reactionMs?: number | null;
}

/** Les évènements qui portent un accusé de réception. */
type AckEvent = 'room:join' | 'game:slap' | 'room:rematch' | 'room:add-bot' | 'room:remove-bot';

/** Le résultat que le serveur renvoie dans l'accusé de `E`. */
type AckResult<E extends AckEvent> = Parameters<Parameters<Events[E]>[1]>[0];

/** Sa branche heureuse. */
type AckOk<E extends AckEvent> = Extract<AckResult<E>, { ok: true }>;

/** Ce qu'un accusé rapporte en plus de son contenu : le temps qu'il a mis. */
export interface Acked<T> {
  result: T;
  /** Aller-retour mesuré au navigateur, en millisecondes. */
  rttMs: number;
}

/**
 * Émet un évènement et attend l'accusé du serveur ; rejette sur refus métier.
 *
 * Un accusé qui n'arrive jamais — serveur arrêté, réseau coupé — doit rejeter
 * lui aussi, sinon un bouton reste mort sans que rien ne l'explique. C'était
 * le cas de tous les boutons de cet écran.
 */
export function request<E extends AckEvent>(
  event: E,
  payload: Parameters<Events[E]>[0],
): Promise<Acked<AckOk<E>>> {
  const sentAt = performance.now();
  // Le canal tient déjà l'expiration et le refus : il ne reste qu'à mesurer.
  return channel
    .request<AckOk<E>>(event, payload)
    .then((result) => ({ result, rttMs: performance.now() - sentAt }));
}

/**
 * Émet sans attendre d'accusé.
 *
 * Trois évènements du protocole n'en ont pas : `room:ready`, `room:leave` et
 * `game:pose`, dont le résultat arrive par `game:event`. On les isole ici pour
 * qu'aucun `socket.emit` brut ne subsiste ailleurs dans le client.
 */
export function send<E extends 'room:ready' | 'room:leave' | 'game:pose'>(
  event: E,
  ...args: Parameters<Events[E]>
): void {
  // Le canal les marque du numéro réservé : le serveur sait alors qu'il n'a
  // rien à répondre, et le client n'ouvre aucune attente à refermer.
  channel.notify(event, args[0]);
}

/**
 * Le tap, sur son propre chemin — volontairement plus court que `request`.
 *
 * Pas de promesse, pas de minuteur d'expiration, pas de verrou : trois
 * allocations et une micro-tâche de moins entre l'intention du joueur et le
 * paquet qui part. `game:slap` est le seul évènement du jeu qui mérite ce
 * traitement, et c'est aussi le seul dont l'accusé porte une information de
 * temps qu'on a le devoir d'afficher. `Channel.ask` existe pour cela et pour
 * rien d'autre.
 *
 * Un accusé perdu ne rejette pas : il ne se passe simplement rien de plus que
 * le retour local, déjà parti. Un tap qui n'a pas d'écho n'a pas besoin d'un
 * message d'erreur, il a besoin que la partie continue.
 *
 * Rend l'instant d'émission, qui sert de référence au temps de réaction.
 */
export function emitSlap(
  payload: SlapPayload,
  onAck: (res: SlapAck | null, rttMs: number) => void,
): number {
  const sentAt = performance.now();

  const settle = (result: AckResult<'game:slap'> | ChannelAck): void => {
    // Le serveur retient cet accusé pendant sa fenêtre d'arbitrage, le temps de
    // départager les taps. Compter cette attente comme du réseau donnerait une
    // latence fausse de cent millisecondes, et un ping affiché qui ment est
    // pire qu'un ping absent.
    const waited =
      'waitedMs' in result && typeof result.waitedMs === 'number' ? result.waitedMs : 0;
    const rttMs = Math.max(0, performance.now() - sentAt - waited);
    if (!result.ok) {
      onAck(null, rttMs);
      return;
    }
    onAck(result as SlapAck, rttMs);
  };

  channel.ask('game:slap', payload, settle);
  return sentAt;
}
