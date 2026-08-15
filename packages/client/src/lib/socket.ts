/**
 * Connexion Socket.IO typée, avec accusés de réception promisifiés.
 *
 * En développement, Vite relaie `/socket.io` vers le serveur local (3005). En
 * production sur Vercel, le canal vit sous la route de la fonction
 * `/api/socket`, d'où `VITE_SOCKET_PATH` injecté au build. Sans barre finale,
 * l'adresse reste exactement celle de la route hébergée ; et `websocket` seul,
 * car le repli en long-polling ne survit pas à un hébergement sans état
 * partagé entre deux requêtes.
 */

import {
  io,
  type ManagerOptions,
  type Socket,
  type SocketOptions,
} from 'socket.io-client';

import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@bataillotom/engine';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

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

/** Socket singleton : une seule connexion pour toute la vie de l'app. */
export const socket: GameSocket = io(options());

/**
 * Fabrique un socket neuf.
 *
 * Sert aux robots de salon (`lib/bot.ts`), qui sont de vrais clients : le
 * serveur de Bataillotom n'a pas de robot à lui, un siège de robot est donc
 * une connexion de plus, ouverte depuis cet onglet.
 */
export function createSocket(): GameSocket {
  return io({ ...options(), forceNew: true });
}

type Events = ClientToServerEvents;

/** Les évènements qui portent un accusé de réception. */
type AckEvent = 'room:join' | 'game:slap' | 'room:rematch';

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
  return new Promise((resolve, reject) => {
    const sentAt = performance.now();
    const timer = setTimeout(
      () => reject(new Error('Le serveur ne répond pas')),
      ACK_TIMEOUT_MS,
    );

    // La liaison au receveur est indispensable : `emit` lit `this._opts`, et
    // une méthode détachée de sa socket échoue sur chaque appel —
    // silencieusement, ce qui est le pire des deux mondes. Piège déjà payé
    // ailleurs ; on ne le repaie pas ici.
    const emit = socket.emit.bind(socket) as (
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
 * Deux évènements du protocole n'en ont pas : `room:ready` et `room:leave`. Un
 * troisième, `game:pose`, n'en a pas non plus — son résultat arrive par
 * `game:event`. On les isole ici pour qu'aucun `socket.emit` brut ne subsiste
 * ailleurs dans le client.
 */
export function send<E extends 'room:ready' | 'room:leave' | 'game:pose'>(
  event: E,
  ...args: Parameters<Events[E]>
): void {
  const emit = socket.emit.bind(socket) as (name: E, ...rest: unknown[]) => void;
  emit(event, ...args);
}

/**
 * Le tap, sur son propre chemin — volontairement plus court que `request`.
 *
 * Pas de promesse, pas de minuteur d'expiration, pas de verrou : trois
 * allocations et une micro-tâche de moins entre l'intention du joueur et le
 * paquet qui part. `game:slap` est le seul évènement du jeu qui mérite ce
 * traitement, et c'est aussi le seul dont l'accusé porte une information de
 * temps qu'on a le devoir d'afficher.
 *
 * Un accusé perdu ne rejette pas : il ne se passe simplement rien de plus que
 * le retour local, déjà parti. Un tap qui n'a pas d'écho n'a pas besoin d'un
 * message d'erreur, il a besoin que la partie continue.
 *
 * Rend l'instant d'émission, qui sert de référence au temps de réaction.
 */
export function emitSlap(
  onAck: (res: { won: boolean; retard: number } | null, rttMs: number) => void,
): number {
  const emit = socket.emit.bind(socket) as (
    name: 'game:slap',
    data: unknown,
    ack: (result: AckResult<'game:slap'>) => void,
  ) => void;

  const sentAt = performance.now();
  emit('game:slap', {}, (result) => {
    // Le serveur retient cet accusé pendant sa fenêtre d'arbitrage, le temps de
    // départager les taps. Compter cette attente comme du réseau donnerait une
    // latence fausse de cent millisecondes, et un ping affiché qui ment est
    // pire qu'un ping absent.
    const waited = 'waitedMs' in result && typeof result.waitedMs === 'number' ? result.waitedMs : 0;
    const rttMs = Math.max(0, performance.now() - sentAt - waited);
    if (!result.ok) {
      onAck(null, rttMs);
      return;
    }
    onAck('won' in result ? { won: result.won, retard: result.retard } : null, rttMs);
  });
  return sentAt;
}
