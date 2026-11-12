/**
 * Une façade minimale compatible Socket.IO, posée sur le canal natif.
 *
 * ## Pourquoi une façade plutôt qu'un portage
 *
 * Socket.IO ne tourne pas sur un Worker, et c'est la seule chose qui empêche de
 * sortir le socket des fonctions — où une connexion n'est plafonnée à trois
 * cents secondes que parce qu'elle vit dans une invocation. Mais réécrire
 * l'aiguillage d'`app.ts`, c'est autant d'occasions de se tromper sur un
 * évènement, un accusé ou un siège — dans le seul jeu de la maison où l'arbitre
 * du tap horodate au millimètre.
 *
 * On imite donc la petite part de Socket.IO que ce serveur utilise réellement —
 * `io.on('connection')`, `socket.on(event, (payload, ack) => …)`,
 * `io.to(cible).emit(…)`, `socket.join/leave`, et le sac `socket.data` où le
 * gestionnaire range la table et le siège — et le câblage existant est réutilisé
 * **tel quel**. Ce qui n'est pas imité n'existe pas ici : ni salles
 * automatiques, ni espaces de noms, ni repli en long-polling.
 *
 * ## Ce qu'il faut savoir
 *
 * `io.to(x)` accepte indifféremment un identifiant de connexion ou un nom de
 * salle, comme Socket.IO : chaque connexion est membre d'une salle portant son
 * propre identifiant. C'est ce qui permet à `io.to(socketId).emit(…)` de
 * fonctionner sans que l'appelant ait à savoir lequel des deux il tient.
 *
 * La façade ignore le transport sous elle : elle ne connaît que `send` et
 * `close`. C'est ce qui lui permet de servir aussi bien derrière un serveur
 * Node (paquet `ws`) que dans un Durable Object (`WebSocketPair`).
 */

import { randomUUID } from 'node:crypto';

import {
  decodeClientFrame,
  encodeFrame,
  hostTimers,
  isNotify,
  HEARTBEAT_TIMEOUT_MS,
  type ChannelAck,
  type TimerHandle,
  type Timers,
} from '@bataillotom/engine';

/** Fréquence de la ronde qui ferme les connexions muettes. */
const SWEEP_MS = 1_000;

/** Horloge et minuteries de la façade, injectables pour les tests. */
export interface ChannelIOOptions {
  now?: () => number;
  timers?: Timers;
}

/** Ce que la façade attend d'une connexion, et rien de plus. */
export interface ChannelSocket {
  send: (data: string) => void;
  close: () => void;
}

/** De quoi piloter une connexion attachée. */
export interface ChannelSession {
  id: string;
  receive: (raw: unknown) => void;
  close: () => void;
}

type Ack1 = (result: ChannelAck) => void;
type Handler = (payload: never, ack: Ack1) => void;

/** Ce que le câblage existant croit manipuler. */
export interface ShimSocket {
  id: string;
  handshake: { address: string; headers: Record<string, unknown> };
  /**
   * Le sac du gestionnaire : code de table et siège.
   *
   * `RoomManager` s'en sert pour retrouver la table d'une action. Sans lui,
   * `socket.data.roomCode` serait `undefined` et pas un seul tap ne trouverait
   * sa partie.
   */
  data: Record<string, unknown>;
  on: (event: string, handler: Handler) => void;
  emit: (event: string, payload?: unknown) => void;
  join: (room: string) => void;
  leave: (room: string) => void;
  disconnect: () => void;
}

interface Live {
  transport: ChannelSocket;
  socket: ShimSocket;
  handlers: Map<string, Handler>;
  rooms: Set<string>;
  /** Dernier cadre reçu de ce client. */
  lastSeen: number;
  /** Le client bat le cœur (`clock:sync`) : son silence veut dire coupure. */
  beating: boolean;
}

export class ChannelIO {
  private connection: ((socket: ShimSocket) => void) | null = null;
  private readonly live = new Map<string, Live>();
  private readonly rooms = new Map<string, Set<string>>();
  private readonly now: () => number;
  private readonly timers: Timers;
  private sweepTimer: TimerHandle | null = null;

  /**
   * Le canal natif n'avait ni ping ni pong : un réseau tombé sans fermeture
   * TCP laissait un siège « présent » indéfiniment. Un client qui bat le cœur
   * (`clock:sync` toutes les 2 s) et se tait {@link HEARTBEAT_TIMEOUT_MS} est
   * fermé ici : le câblage le marque absent, comme pour une vraie coupure. Un
   * ancien client, qui ne bat pas, n'est jamais fermé pour son silence.
   */
  constructor(options: ChannelIOOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.timers = options.timers ?? hostTimers;
  }

  /** Le seul évènement de serveur qu'on imite. */
  on(event: 'connection', handler: (socket: ShimSocket) => void): void {
    if (event === 'connection') this.connection = handler;
  }

  /**
   * Une cible d'émission : une connexion, ou une salle.
   *
   * On essaie d'abord l'identifiant de connexion, comme Socket.IO, pour que
   * `io.to(socketId)` marche sans rien savoir de plus.
   */
  to(target: string): { emit: (event: string, payload?: unknown) => void } {
    return {
      emit: (event, payload) => {
        const direct = this.live.get(target);
        if (direct) {
          this.push(direct, event, payload);
          return;
        }
        for (const id of this.rooms.get(target) ?? []) {
          const member = this.live.get(id);
          if (member) this.push(member, event, payload);
        }
      },
    };
  }

  /** Le nombre de connexions ouvertes, pour les sondes de diagnostic. */
  get clientsCount(): number {
    return this.live.size;
  }

  attach(
    transport: ChannelSocket,
    address: string,
    headers: Record<string, unknown> = {},
  ): ChannelSession {
    const id = randomUUID();
    const handlers = new Map<string, Handler>();
    const rooms = new Set<string>([id]);
    this.rooms.set(id, new Set([id]));

    const socket: ShimSocket = {
      id,
      handshake: { address, headers },
      data: {},
      on: (event, handler) => {
        handlers.set(event, handler);
      },
      emit: (event, payload) => {
        const self = this.live.get(id);
        if (self) this.push(self, event, payload);
      },
      join: (room) => {
        rooms.add(room);
        const set = this.rooms.get(room) ?? new Set<string>();
        set.add(id);
        this.rooms.set(room, set);
      },
      leave: (room) => {
        rooms.delete(room);
        this.dropFromRoom(id, room);
      },
      disconnect: () => {
        this.detach(id);
        transport.close();
      },
    };

    const entry: Live = { transport, socket, handlers, rooms, lastSeen: this.now(), beating: false };
    this.live.set(id, entry);
    this.connection?.(socket);

    return {
      id,
      receive: (raw) => {
        this.receive(id, raw);
      },
      close: () => {
        this.detach(id);
      },
    };
  }

  // ── plomberie ──────────────────────────────────────────────────────────

  private push(entry: Live, event: string, payload: unknown): void {
    entry.transport.send(encodeFrame({ t: 'ev', e: event, d: payload }));
  }

  private receive(id: string, raw: unknown): void {
    const entry = this.live.get(id);
    if (!entry) return;

    entry.lastSeen = this.now();
    const frame = decodeClientFrame(raw);
    if (frame?.e === 'clock:sync' && !entry.beating) {
      entry.beating = true;
      this.startSweep();
    }
    // Un cadre illisible est ignoré : couper la connexion pour un octet de
    // travers ferait boucler un client déjà en peine.
    if (!frame) return;

    const handler = entry.handlers.get(frame.e);

    // Une demande sans numéro n'attend rien : `game:pose`, `room:ready` et
    // `room:leave` n'ont pas d'accusé dans le protocole, et lui en fabriquer un
    // ferait répondre le serveur à une question que personne n'a posée.
    const silent = isNotify(frame);
    const reply: Ack1 = silent
      ? () => undefined
      : (result) => {
          entry.transport.send(encodeFrame({ t: 'ack', id: frame.id, r: result }));
        };

    if (!handler) {
      reply({ ok: false, error: 'Demande inconnue' });
      return;
    }

    try {
      handler(frame.d as never, reply);
    } catch (error) {
      // Le câblage d'origine attrape déjà ses erreurs métier ; ce filet ne sert
      // qu'à ce qu'une exception imprévue n'abatte pas la connexion.
      console.error('Demande en échec', frame.e, error);
      reply({ ok: false, error: 'Une erreur inattendue est survenue' });
    }
  }

  private startSweep(): void {
    if (this.sweepTimer !== null) return;
    const sweep = (): void => {
      this.sweepTimer = null;
      const now = this.now();
      let beating = 0;
      for (const [id, entry] of [...this.live]) {
        if (!entry.beating) continue;
        if (now - entry.lastSeen > HEARTBEAT_TIMEOUT_MS) {
          this.detach(id);
          try {
            entry.transport.close();
          } catch {
            /* déjà fermé */
          }
        } else {
          beating += 1;
        }
      }
      if (beating > 0) this.sweepTimer = this.timers.set(sweep, SWEEP_MS);
    };
    this.sweepTimer = this.timers.set(sweep, SWEEP_MS);
  }

  private dropFromRoom(id: string, room: string): void {
    const set = this.rooms.get(room);
    if (!set) return;
    set.delete(id);
    if (set.size === 0) this.rooms.delete(room);
  }

  private detach(id: string): void {
    const entry = this.live.get(id);
    if (!entry) return;
    this.live.delete(id);
    for (const room of entry.rooms) this.dropFromRoom(id, room);

    // Prévenu en dernier : le gestionnaire va diffuser aux sièges restants, et
    // cette connexion ne doit plus en faire partie.
    const bye = entry.handlers.get('disconnect');
    try {
      bye?.(undefined as never, () => undefined);
    } catch (error) {
      console.error('Fermeture mal refermée', error);
    }
  }
}
