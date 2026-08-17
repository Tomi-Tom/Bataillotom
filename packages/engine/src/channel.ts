/**
 * Le canal temps réel, côté client.
 *
 * Reprend ce que Socket.IO rendait invisible : corréler une réponse à sa
 * demande, prévenir qui écoute, et se rouvrir tout seul après une coupure. Le
 * WebSocket natif, lui, existe partout — y compris là où aucune durée maximale
 * n'est imposée à une connexion, ce qui est toute la raison de ce fichier.
 *
 * Trois chemins de sortie, et ils ne se valent pas :
 *
 * - `request` — une promesse, pour tout ce qui a un bouton derrière ;
 * - `ask` — un rappel nu, réservé au tap : dans un jeu de réflexe, chaque
 *   allocation entre l'intention du joueur et le paquet qui part se paie ;
 * - `notify` — rien du tout, pour les trois évènements sans accusé.
 *
 * La fabrique de socket et l'horloge sont injectées : le canal se teste ainsi
 * entièrement sans réseau, et ne dépend d'aucun hôte.
 */

import type { ChannelAck } from './protocol.js';
import { decodeServerFrame, encodeFrame, NO_ACK } from './transport.js';

/**
 * Ce que le canal attend d'une horloge.
 *
 * Le moteur n'a le droit de dépendre d'aucun hôte : ni DOM, ni Node. Les
 * minuteries sont donc décrites ici et lues sur l'objet global au moment de
 * s'en servir — jamais capturées au chargement, sans quoi une horloge simulée
 * installée plus tard resterait sans effet.
 */
export type TimerHandle = unknown;

export interface Timers {
  set: (run: () => void, delay: number) => TimerHandle;
  clear: (handle: TimerHandle) => void;
}

interface TimerHost {
  setTimeout?: (run: () => void, delay: number) => TimerHandle;
  clearTimeout?: (handle: TimerHandle) => void;
}

/** L'horloge de l'hôte, quelle qu'elle soit : navigateur, Node ou Worker. */
export const hostTimers: Timers = {
  set: (run, delay) => (globalThis as TimerHost).setTimeout?.(run, delay),
  clear: (handle) => {
    (globalThis as TimerHost).clearTimeout?.(handle);
  },
};

/** Ce que le canal attend d'un WebSocket, et rien de plus. */
export interface SocketLike {
  send: (data: string) => void;
  close: () => void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
}

/** Au-delà, on considère que le serveur ne répondra plus. */
export const ACK_TIMEOUT_MS = 8_000;

/**
 * Attente entre deux tentatives de reconnexion.
 *
 * On double à chaque échec, jusqu'à un plafond : une coupure d'une heure ne
 * doit pas produire des milliers de tentatives, et une coupure d'une seconde ne
 * doit pas se faire attendre. Le plancher est court parce que ce jeu se joue au
 * doigt : quelques centaines de millisecondes hors ligne sont déjà une manche
 * perdue.
 */
const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 10_000;

/** Ce qui attend une réponse : soit une promesse, soit un simple rappel. */
interface Pending {
  settle: (result: ChannelAck) => void;
  timer: TimerHandle | null;
  /** Appelé quand la réponse n'arrivera jamais. Absent sur le chemin du tap. */
  abort: ((reason: string) => void) | null;
}

type Listener = (payload: never) => void;

export class Channel {
  private socket: SocketLike | null = null;
  /** Le zéro est réservé aux demandes sans accusé : on commence à un. */
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private retryMs = RETRY_MIN_MS;
  private retryTimer: TimerHandle | null = null;
  private stopped = false;

  /** Vrai entre l'ouverture effective et la coupure. */
  connected = false;

  constructor(
    private readonly open: () => SocketLike,
    private readonly timers: Timers = hostTimers,
  ) {
    this.connectSocket();
  }

  /** Le nombre de réponses attendues. Sert aux tests et au diagnostic. */
  get waiting(): number {
    return this.pending.size;
  }

  // ── écoute ─────────────────────────────────────────────────────────────

  on(event: string, handler: (payload: never) => void): void {
    const set = this.listeners.get(event) ?? new Set<Listener>();
    set.add(handler);
    this.listeners.set(event, set);
  }

  off(event: string, handler: (payload: never) => void): void {
    this.listeners.get(event)?.delete(handler);
  }

  private emit(event: string, payload?: unknown): void {
    for (const handler of this.listeners.get(event) ?? []) {
      (handler as (value: unknown) => void)(payload);
    }
  }

  // ── demandes ───────────────────────────────────────────────────────────

  /**
   * Émet une demande et attend l'accusé du serveur.
   *
   * Rejette dans trois cas, et il faut les trois : refus métier, silence
   * prolongé, et coupure de la connexion. Sans le troisième, un bouton
   * resterait bloqué jusqu'au délai de garde à chaque reconnexion.
   *
   * L'accusé est rendu **entier** : les réponses de ce jeu portent leurs champs
   * à plat, et `room:join` comme `game:slap` en dépendent.
   */
  request<T>(event: string, payload: unknown): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = this.send(event, payload);
      if (id === null) {
        reject(new Error('Pas de connexion au serveur'));
        return;
      }

      const timer = this.timers.set(() => {
        this.pending.delete(id);
        reject(new Error('Le serveur ne répond pas'));
      }, ACK_TIMEOUT_MS);

      this.pending.set(id, {
        timer,
        settle: (result) => {
          if (result.ok) resolve(result as T);
          else reject(new Error(result.error));
        },
        abort: (reason) => reject(new Error(reason)),
      });
    });
  }

  /**
   * Émet et rend l'accusé par rappel — le chemin du tap, et de lui seul.
   *
   * Pas de promesse, pas de minuteur d'expiration : trois allocations et une
   * micro-tâche de moins entre l'intention du joueur et le paquet qui part.
   * L'attente ne fuit pas pour autant — le serveur accuse **tous** les taps, et
   * ce qui resterait en vol est libéré à la coupure.
   *
   * Un accusé perdu ne signale rien : un tap sans écho n'a pas besoin d'un
   * message d'erreur, il a besoin que la partie continue.
   */
  ask(event: string, payload: unknown, onAck: (result: ChannelAck) => void): void {
    const id = this.send(event, payload);
    if (id === null) return;
    this.pending.set(id, { timer: null, settle: onAck, abort: null });
  }

  /**
   * Émet sans rien attendre en retour.
   *
   * `room:ready`, `room:leave` et `game:pose` n'ont pas d'accusé dans le
   * protocole : leur ouvrir une attente reviendrait à empiler une entrée par
   * carte posée, sur toute une partie.
   */
  notify(event: string, payload: unknown): void {
    const socket = this.socket;
    if (socket === null || !this.connected) return;
    socket.send(encodeFrame({ t: 'req', id: NO_ACK, e: event, d: payload }));
  }

  /**
   * Coupe volontairement, sans rouvrir toute seule.
   *
   * Reprend la sémantique de Socket.IO : après `disconnect`, plus aucune
   * tentative tant qu'on n'a pas rappelé `connect`.
   */
  disconnect(): void {
    this.stopped = true;
    if (this.retryTimer !== null) this.timers.clear(this.retryTimer);
    this.retryTimer = null;
    this.socket?.close();
    this.socket = null;
    this.abortPending('Connexion fermée');
    if (this.connected) {
      this.connected = false;
      this.emit('disconnect');
    }
  }

  /** Rouvre après une coupure demandée, et réarme les reconnexions. */
  connect(): void {
    if (this.socket !== null) return;
    this.stopped = false;
    this.retryMs = RETRY_MIN_MS;
    this.connectSocket();
  }

  /** Ferme pour de bon : aucune reconnexion ne sera tentée. */
  close(): void {
    this.disconnect();
  }

  // ── plomberie ──────────────────────────────────────────────────────────

  /** Envoie une demande numérotée. Rend son numéro, ou `null` si hors ligne. */
  private send(event: string, payload: unknown): number | null {
    const socket = this.socket;
    if (socket === null || !this.connected) return null;
    const id = this.nextId;
    this.nextId += 1;
    socket.send(encodeFrame({ t: 'req', id, e: event, d: payload }));
    return id;
  }

  private connectSocket(): void {
    if (this.stopped) return;
    const socket = this.open();
    this.socket = socket;

    socket.onopen = () => {
      this.connected = true;
      this.retryMs = RETRY_MIN_MS;
      this.emit('connect');
    };

    socket.onmessage = (event) => {
      this.receive(event.data);
    };

    socket.onclose = () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.socket = null;
      // Ce qui était en vol décrit une réponse qui n'arrivera jamais.
      this.abortPending('Connexion perdue');
      if (wasConnected) this.emit('disconnect');
      this.scheduleRetry();
    };

    socket.onerror = () => {
      // Rien à faire : la fermeture suit, et c'est elle qui décide.
    };
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retryTimer !== null) return;
    const wait = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
    this.retryTimer = this.timers.set(() => {
      this.retryTimer = null;
      this.connectSocket();
    }, wait);
  }

  private receive(raw: unknown): void {
    const frame = decodeServerFrame(raw);
    // Un message illisible est ignoré : il ne doit ni casser la partie en
    // cours, ni faire tomber la connexion sur laquelle elle repose.
    if (!frame) return;

    if (frame.t === 'ev') {
      this.emit(frame.e, frame.d);
      return;
    }

    const waiting = this.pending.get(frame.id);
    if (!waiting) return;
    this.pending.delete(frame.id);
    if (waiting.timer !== null) this.timers.clear(waiting.timer);
    waiting.settle(frame.r);
  }

  private abortPending(reason: string): void {
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const entry of waiting) {
      if (entry.timer !== null) this.timers.clear(entry.timer);
      entry.abort?.(reason);
    }
  }
}
