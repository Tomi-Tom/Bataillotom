/**
 * La connexion, et le seul endroit du client qui parle au serveur.
 *
 * Deux transports, une seule surface. Socket.IO reste en place tant que rien ne
 * le remplace ; renseignez {@link CHANNEL_URL} et le socket vise un Durable
 * Object — une seule instance pour tout le monde, et **aucune connexion bornée
 * dans le temps**. Une fonction plafonne une invocation à trois cents secondes,
 * et la connexion vit dedans : une partie longue s'y faisait couper net.
 *
 * En développement, Vite relaie `/socket.io` vers le serveur local (3005). En
 * production sur Vercel, le canal Socket.IO vit sous la route de la fonction,
 * d'où `VITE_SOCKET_PATH` injecté au build. Sans barre finale, l'adresse reste
 * exactement celle de la route hébergée ; et `websocket` seul, car le repli en
 * long-polling ne survit pas à un hébergement sans état partagé entre deux
 * requêtes.
 *
 * Un piège déjà payé, et qu'on ne repaie pas : `socket.emit` détaché de sa
 * socket échoue silencieusement à chaque appel, parce qu'il lit `this._opts`.
 * On le lie donc systématiquement.
 */

import {
  io,
  type ManagerOptions,
  type Socket,
  type SocketOptions,
} from 'socket.io-client';

import { setClockSource, type ClockEstimate } from './serverClock.js';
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

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * L'adresse du canal WebSocket natif, s'il doit remplacer Socket.IO.
 *
 * Vide, rien ne change. Renseignée, c'est une **adresse séparée**, et cela
 * suffit à décider : canal natif, et son chemin est le sien. Aucun réglage ne
 * peut l'écraser — {@link channelUrlFrom} jette tout chemin qu'on lui donnerait,
 * parce qu'une variable d'environnement avait un jour écrasé celui de Socket.IO
 * et fait tomber la production.
 */
const CHANNEL_URL = (import.meta.env.VITE_CHANNEL_URL ?? '') as string;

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

const native = CHANNEL_URL === '' ? null : new Channel(() => adapt(channelUrlFrom(CHANNEL_URL)));

function socketPath(): string {
  const configured: unknown = import.meta.env.VITE_SOCKET_PATH;
  return typeof configured === 'string' && configured.length > 0 ? configured : '/socket.io';
}

function options(): Partial<ManagerOptions & SocketOptions> {
  return {
    path: socketPath(),
    addTrailingSlash: false,
    autoConnect: true,
    transports: ['websocket'],
  };
}

/** Socket.IO, tant qu'il sert. Muet dès que le canal natif prend la main. */
const legacy: GameSocket | null = native === null ? io(options()) : null;

/**
 * L'heure du serveur. Le canal natif la tient lui-même (battement de cœur) ;
 * sous Socket.IO, on fait la même chose à la main : un `clock:sync` toutes les
 * deux secondes, l'échantillon au plus petit aller-retour. Un ancien serveur
 * ne répond pas : la mesure reste vide et `serverClock.ts` se replie.
 */
let legacyClock: ClockEstimate | null = null;
if (native !== null) {
  setClockSource(() => native.clock);
} else if (legacy !== null) {
  setClockSource(() => legacyClock);
  const sync = (): void => {
    if (!legacy.connected) return;
    const c = Date.now();
    legacy
      .timeout(1_500)
      .emit('clock:sync', { c, r: legacyClock?.rttMs }, (error: unknown, res: { ok: boolean; s?: number }) => {
        if (error !== null && error !== undefined) return;
        if (!res.ok || typeof res.s !== 'number') return;
        const now = Date.now();
        const rttMs = now - c;
        const offsetMs = res.s - (c + rttMs / 2);
        // L'échantillon le plus rapide est le plus juste ; on le laisse
        // vieillir un peu pour suivre une dérive d'horloge.
        if (legacyClock === null || rttMs <= legacyClock.rttMs * 1.2) legacyClock = { offsetMs, rttMs };
      });
  };
  legacy.on('connect', sync);
  if (typeof window !== 'undefined') window.setInterval(sync, 2_000);
}

/**
 * La connexion, quel que soit le transport.
 *
 * Les deux offrent la même surface à l'application — `on`, `off`, `connected` —
 * et c'est ce qui permet de basculer sans toucher un seul écran.
 */
export const socket = (native ?? legacy) as unknown as GameSocket;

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

/** Au-delà, on considère que le serveur ne répondra plus. */
export const ACK_TIMEOUT_MS = 8_000;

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

  if (native !== null) {
    // Le canal tient déjà l'expiration et le refus : il ne reste qu'à mesurer.
    return native
      .request<AckOk<E>>(event, payload)
      .then((result) => ({ result, rttMs: performance.now() - sentAt }));
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Le serveur ne répond pas')),
      ACK_TIMEOUT_MS,
    );

    // La liaison au receveur est indispensable : `emit` lit `this._opts`, et
    // une méthode détachée de sa socket échoue sur chaque appel —
    // silencieusement, ce qui est le pire des deux mondes.
    const wire = legacy as GameSocket;
    const emit = wire.emit.bind(wire) as (
      name: E,
      data: unknown,
      ack: (result: AckResult<E>) => void,
    ) => void;

    emit(event, payload, (result) => {
      clearTimeout(timer);
      const rttMs = performance.now() - sentAt;
      if (result.ok) resolve({ result: result as AckOk<E>, rttMs });
      else reject(new Error(result.error));
    });
  });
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
  if (native !== null) {
    // Le canal les marque du numéro réservé : le serveur sait alors qu'il n'a
    // rien à répondre, et le client n'ouvre aucune attente à refermer.
    native.notify(event, args[0]);
    return;
  }
  const wire = legacy as GameSocket;
  const emit = wire.emit.bind(wire) as (name: E, ...rest: unknown[]) => void;
  emit(event, ...args);
}

/**
 * Le tap, sur son propre chemin — volontairement plus court que `request`.
 *
 * Pas de promesse, pas de minuteur d'expiration, pas de verrou : trois
 * allocations et une micro-tâche de moins entre l'intention du joueur et le
 * paquet qui part. `game:slap` est le seul évènement du jeu qui mérite ce
 * traitement, et c'est aussi le seul dont l'accusé porte une information de
 * temps qu'on a le devoir d'afficher. Les deux transports lui offrent le même
 * chemin court : `Channel.ask` existe pour cela et pour rien d'autre.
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

  if (native !== null) {
    native.ask('game:slap', payload, settle);
    return sentAt;
  }

  const wire = legacy as GameSocket;
  const emit = wire.emit.bind(wire) as (
    name: 'game:slap',
    data: unknown,
    ack: (result: AckResult<'game:slap'>) => void,
  ) => void;

  emit('game:slap', payload, settle);
  return sentAt;
}
