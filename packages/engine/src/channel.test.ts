import { describe, it, expect, vi } from 'vitest';
import { Channel, type SocketLike, type Timers } from './channel.js';
import { channelUrlFrom, CHANNEL_PATH } from './protocol.js';
import { decodeClientFrame, encodeFrame, NO_ACK } from './transport.js';

/* ------------------------------------------------------------------ */
/* Outillage : un faux socket et une horloge pilotée                   */
/* ------------------------------------------------------------------ */

interface FakeSocket extends SocketLike {
  sent: string[];
  closed: boolean;
  /** Simule l'ouverture effective côté serveur. */
  open: () => void;
  /** Simule une coupure. */
  drop: () => void;
  /** Simule un message venu du serveur. */
  deliver: (raw: unknown) => void;
  /** Les demandes envoyées, déjà décodées. */
  requests: () => { id: number; e: string; d: unknown }[];
}

function fakeSocket(): FakeSocket {
  const socket: FakeSocket = {
    sent: [],
    closed: false,
    send: (data) => {
      socket.sent.push(data);
    },
    close: () => {
      socket.closed = true;
    },
    onopen: null,
    onclose: null,
    onmessage: null,
    onerror: null,
    open: () => socket.onopen?.(),
    drop: () => socket.onclose?.(),
    deliver: (raw) => socket.onmessage?.({ data: raw }),
    requests: () =>
      socket.sent
        .map((raw) => decodeClientFrame(raw))
        .filter((frame): frame is NonNullable<typeof frame> => frame !== null)
        .map(({ id, e, d }) => ({ id, e, d })),
  };
  return socket;
}

/** Horloge pilotée : aucune attente réelle dans les tests. */
function fakeTimers(): Timers & { advance: (ms: number) => void; pending: () => number } {
  let now = 0;
  let next = 1;
  const jobs = new Map<number, { at: number; run: () => void }>();
  return {
    set: (run, delay) => {
      const handle = next++;
      jobs.set(handle, { at: now + delay, run });
      return handle;
    },
    clear: (handle) => {
      jobs.delete(handle as number);
    },
    advance: (ms) => {
      now += ms;
      for (const [handle, job] of [...jobs].sort((a, b) => a[1].at - b[1].at)) {
        if (job.at <= now) {
          jobs.delete(handle);
          job.run();
        }
      }
    },
    pending: () => jobs.size,
  };
}

/** Un canal ouvert, avec son socket et son horloge sous la main. */
function connected() {
  const sockets: FakeSocket[] = [];
  const timers = fakeTimers();
  const channel = new Channel(() => {
    const socket = fakeSocket();
    sockets.push(socket);
    return socket;
  }, timers, { heartbeat: false });
  sockets[0]!.open();
  return { channel, timers, sockets, socket: () => sockets[sockets.length - 1]! };
}

/* ------------------------------------------------------------------ */
/* Les demandes                                                        */
/* ------------------------------------------------------------------ */

describe('channel — demandes et accusés', () => {
  it('corrèle l’accusé à sa demande, dans le désordre', async () => {
    const { channel, socket } = connected();
    const first = channel.request<{ ok: true; seat: number }>('room:join', { roomCode: '' });
    const second = channel.request<{ ok: true; seat: number }>('room:add-bot', {});

    const [a, b] = socket().requests();
    // On répond à la seconde d'abord : rien ne garantit l'ordre sur le fil.
    socket().deliver(encodeFrame({ t: 'ack', id: b!.id, r: { ok: true, seat: 1 } }));
    socket().deliver(encodeFrame({ t: 'ack', id: a!.id, r: { ok: true, seat: 0 } }));

    await expect(first).resolves.toEqual({ ok: true, seat: 0 });
    await expect(second).resolves.toEqual({ ok: true, seat: 1 });
  });

  it('rend l’accusé entier, champs libres compris', async () => {
    const { channel, socket } = connected();
    const asked = channel.request<{ ok: true; won: boolean; retard: number; waitedMs: number }>(
      'game:slap',
      {},
    );
    const [frame] = socket().requests();
    socket().deliver(
      encodeFrame({ t: 'ack', id: frame!.id, r: { ok: true, won: true, retard: 0, waitedMs: 97 } }),
    );
    await expect(asked).resolves.toEqual({ ok: true, won: true, retard: 0, waitedMs: 97 });
  });

  it('rejette avec le motif du refus', async () => {
    const { channel, socket } = connected();
    const asked = channel.request('room:join', { roomCode: 'ZZZZ' });
    const [frame] = socket().requests();
    socket().deliver(
      encodeFrame({ t: 'ack', id: frame!.id, r: { ok: false, error: 'Table introuvable' } }),
    );
    await expect(asked).rejects.toThrow('Table introuvable');
  });

  it('rejette après un silence prolongé', async () => {
    const { channel, timers } = connected();
    const asked = channel.request('room:rematch', {});
    const caught = asked.catch((error: Error) => error.message);
    timers.advance(9_000);
    expect(await caught).toBe('Le serveur ne répond pas');
  });

  it('rejette ce qui est en vol quand la connexion tombe', async () => {
    const { channel, socket } = connected();
    const asked = channel.request('room:join', { roomCode: '' });
    const caught = asked.catch((error: Error) => error.message);
    socket().drop();
    // Sans ce rejet, un bouton resterait mort jusqu'au délai de garde à chaque
    // reconnexion — huit secondes de silence pour rien.
    expect(await caught).toBe('Connexion perdue');
  });

  it('refuse d’émettre sans connexion', async () => {
    const timers = fakeTimers();
    const channel = new Channel(() => fakeSocket(), timers, { heartbeat: false });
    await expect(channel.request('room:join', {})).rejects.toThrow('Pas de connexion au serveur');
  });

  it('ne laisse aucune minuterie derrière un accusé reçu', async () => {
    const { channel, socket, timers } = connected();
    const asked = channel.request('room:add-bot', {});
    const [frame] = socket().requests();
    socket().deliver(encodeFrame({ t: 'ack', id: frame!.id, r: { ok: true, seat: 1 } }));
    await asked;
    expect(timers.pending()).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Le tap : le chemin court                                            */
/* ------------------------------------------------------------------ */

describe('channel — le chemin court du tap', () => {
  it('rend l’accusé par rappel, sans promesse ni minuterie', () => {
    const { channel, socket, timers } = connected();
    const seen: unknown[] = [];
    channel.ask('game:slap', {}, (result) => seen.push(result));
    // Pas une seule minuterie armée : c'est tout l'objet de ce chemin.
    expect(timers.pending()).toBe(0);

    const [frame] = socket().requests();
    socket().deliver(
      encodeFrame({ t: 'ack', id: frame!.id, r: { ok: true, won: false, retard: 40, waitedMs: 12 } }),
    );
    expect(seen).toEqual([{ ok: true, won: false, retard: 40, waitedMs: 12 }]);
  });

  it('ne rappelle rien quand la connexion est morte', () => {
    const timers = fakeTimers();
    const channel = new Channel(() => fakeSocket(), timers, { heartbeat: false });
    const seen: unknown[] = [];
    // Un tap sans écho n'a pas besoin d'un message d'erreur : il a besoin que
    // la partie continue.
    expect(() => channel.ask('game:slap', {}, (r) => seen.push(r))).not.toThrow();
    expect(seen).toEqual([]);
  });

  it('n’attend pas deux fois le même accusé', () => {
    const { channel, socket } = connected();
    const seen: unknown[] = [];
    channel.ask('game:slap', {}, (result) => seen.push(result));
    const [frame] = socket().requests();
    const ack = encodeFrame({ t: 'ack', id: frame!.id, r: { ok: true, won: true, retard: 0 } });
    socket().deliver(ack);
    socket().deliver(ack);
    expect(seen).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
/* Les évènements sans accusé                                          */
/* ------------------------------------------------------------------ */

describe('channel — les évènements sans accusé', () => {
  it('émet sous le numéro réservé, et n’ouvre aucune attente', () => {
    const { channel, socket, timers } = connected();
    channel.notify('game:pose', undefined);
    const [frame] = socket().requests();
    expect(frame?.id).toBe(NO_ACK);
    expect(frame?.e).toBe('game:pose');
    expect(timers.pending()).toBe(0);
    expect(channel.waiting).toBe(0);
  });

  it('ignore un accusé arrivé sur le numéro réservé', () => {
    const { channel, socket } = connected();
    channel.notify('room:ready', { ready: true });
    expect(() => {
      socket().deliver(encodeFrame({ t: 'ack', id: NO_ACK, r: { ok: true } }));
    }).not.toThrow();
  });

  it('ne jette pas quand la connexion est absente', () => {
    const channel = new Channel(() => fakeSocket(), fakeTimers(), { heartbeat: false });
    expect(() => channel.notify('room:leave', undefined)).not.toThrow();
  });
});

/* ------------------------------------------------------------------ */
/* Les messages poussés                                                */
/* ------------------------------------------------------------------ */

describe('channel — écoute', () => {
  it('distribue un évènement poussé à ceux qui écoutent', () => {
    const { channel, socket } = connected();
    const seen: unknown[] = [];
    const handler = (payload: unknown) => seen.push(payload);
    channel.on('game:event', handler as never);
    socket().deliver(encodeFrame({ t: 'ev', e: 'game:event', d: { event: { type: 'pile-won' } } }));
    expect(seen).toEqual([{ event: { type: 'pile-won' } }]);

    channel.off('game:event', handler as never);
    socket().deliver(encodeFrame({ t: 'ev', e: 'game:event', d: { event: { type: 'slap-in' } } }));
    expect(seen).toHaveLength(1);
  });

  it('annonce l’ouverture et la coupure comme Socket.IO', () => {
    const sockets: FakeSocket[] = [];
    const timers = fakeTimers();
    const channel = new Channel(() => {
      const socket = fakeSocket();
      sockets.push(socket);
      return socket;
    }, timers, { heartbeat: false });

    const journal: string[] = [];
    channel.on('connect', (() => journal.push('connect')) as never);
    channel.on('disconnect', (() => journal.push('disconnect')) as never);

    sockets[0]!.open();
    expect(channel.connected).toBe(true);
    sockets[0]!.drop();
    expect(channel.connected).toBe(false);
    expect(journal).toEqual(['connect', 'disconnect']);
  });

  it('ignore un message illisible sans tomber', () => {
    const { channel, socket } = connected();
    expect(() => socket().deliver('}{')).not.toThrow();
    expect(channel.connected).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* La reconnexion                                                      */
/* ------------------------------------------------------------------ */

describe('channel — reconnexion', () => {
  it('rouvre après une coupure, en espaçant les tentatives', () => {
    const { channel, timers, sockets, socket } = connected();
    socket().drop();
    expect(sockets).toHaveLength(1);

    timers.advance(500);
    expect(sockets).toHaveLength(2);

    // Deuxième échec : l'attente double, elle ne recommence pas à zéro.
    sockets[1]!.drop();
    timers.advance(500);
    expect(sockets).toHaveLength(2);
    timers.advance(500);
    expect(sockets).toHaveLength(3);

    sockets[2]!.open();
    expect(channel.connected).toBe(true);
  });

  it('remet l’attente à plat après une ouverture réussie', () => {
    const { timers, sockets, socket } = connected();
    socket().drop();
    timers.advance(500);
    sockets[1]!.drop();
    timers.advance(1_000);
    sockets[2]!.open();
    sockets[2]!.drop();
    // Réussir puis retomber ne doit pas hériter du plafond précédent.
    timers.advance(500);
    expect(sockets).toHaveLength(4);
  });

  it('ne rouvre plus après une coupure demandée, et repart sur ordre', () => {
    const { channel, timers, sockets, socket } = connected();
    channel.disconnect();
    expect(socket().closed).toBe(true);
    timers.advance(60_000);
    expect(sockets).toHaveLength(1);

    channel.connect();
    expect(sockets).toHaveLength(2);
  });

  it('plafonne l’attente entre deux tentatives', () => {
    const { timers, sockets, socket } = connected();
    socket().drop();
    for (let i = 0; i < 12; i++) {
      timers.advance(10_000);
      sockets[sockets.length - 1]!.drop();
    }
    // Douze échecs, douze tentatives : sans plafond, la douzième se ferait
    // attendre plus de deux minutes.
    expect(sockets.length).toBeGreaterThanOrEqual(12);
  });
});

/* ------------------------------------------------------------------ */
/* L'adresse du canal                                                  */
/* ------------------------------------------------------------------ */

describe('channelUrlFrom — le chemin est le nôtre', () => {
  it('bascule le schéma vers WebSocket', () => {
    expect(channelUrlFrom('https://salon.example.workers.dev')).toBe(
      `wss://salon.example.workers.dev${CHANNEL_PATH}`,
    );
    expect(channelUrlFrom('http://127.0.0.1:8787')).toBe(`ws://127.0.0.1:8787${CHANNEL_PATH}`);
  });

  it('écrase tout chemin fourni par le réglage', () => {
    // Le piège déjà payé : un réglage qui impose son chemin, et la production
    // tombe. Une adresse séparée signifie canal natif — le chemin est le sien.
    expect(channelUrlFrom('https://salon.example.workers.dev/api/socket')).toBe(
      `wss://salon.example.workers.dev${CHANNEL_PATH}`,
    );
    expect(channelUrlFrom('wss://salon.example.workers.dev/?x=1#y')).toBe(
      `wss://salon.example.workers.dev${CHANNEL_PATH}`,
    );
  });
});

/* ------------------------------------------------------------------ */
/* L'horloge de l'hôte                                                 */
/* ------------------------------------------------------------------ */

describe('channel — horloge de l’hôte', () => {
  it('lit les minuteries au moment de s’en servir', () => {
    // Capturées au chargement, une horloge simulée installée plus tard
    // resterait sans effet — et tous les tests de temps deviendraient faux.
    vi.useFakeTimers();
    try {
      const sockets: FakeSocket[] = [];
      const channel = new Channel(() => {
        const socket = fakeSocket();
        sockets.push(socket);
        return socket;
      });
      sockets[0]!.open();
      const asked = channel.request('room:join', {});
      const caught = asked.catch((error: Error) => error.message);
      vi.advanceTimersByTime(9_000);
      return expect(caught).resolves.toBe('Le serveur ne répond pas');
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ------------------------------------------------------------------ */
/* Battement de cœur et horloge                                        */
/* ------------------------------------------------------------------ */

describe('channel — battement de cœur', () => {
  function beating() {
    let now = 1_000;
    const timers = fakeTimers();
    const sockets: FakeSocket[] = [];
    const channel = new Channel(
      () => {
        const socket = fakeSocket();
        sockets.push(socket);
        return socket;
      },
      timers,
      { now: () => now },
    );
    sockets[0]!.open();
    const tick = (ms: number): void => {
      for (let t = 0; t < ms; t += 100) {
        now += 100;
        timers.advance(100);
      }
    };
    return { channel, sockets, tick, setNow: (v: number) => (now = v), getNow: () => now };
  }

  it('envoie un clock:sync dès la première seconde puis toutes les 2 s, et en tire l’heure du serveur', () => {
    const { channel, sockets, tick, getNow } = beating();
    tick(1_000);
    const syncs = sockets[0]!.requests().filter((r) => r.e === 'clock:sync');
    expect(syncs).toHaveLength(1);
    const sent = (syncs[0]!.d as { c: number }).c;
    tick(100); // 100 ms d'aller-retour
    // Le serveur a 5 000 ms d'avance sur le client.
    sockets[0]!.deliver(encodeFrame({ t: 'ack', id: syncs[0]!.id, r: { ok: true, c: sent, s: sent + 50 + 5_000 } }));
    expect(channel.clock).toEqual({ offsetMs: 5_000, rttMs: 100 });
    expect(channel.serverNow()).toBe(getNow() + 5_000);
    tick(2_000);
    expect(sockets[0]!.requests().filter((r) => r.e === 'clock:sync')).toHaveLength(2);
  });

  it('déclare la liaison perdue après 5 s de silence, puis rouvre', () => {
    const { channel, sockets, tick } = beating();
    const lost = vi.fn();
    channel.on('disconnect', lost);
    tick(2_000);
    const [sync] = sockets[0]!.requests();
    sockets[0]!.deliver(encodeFrame({ t: 'ack', id: sync!.id, r: { ok: true, c: 0, s: 0 } }));
    // Plus rien ne revient, et le navigateur ne voit aucune fermeture.
    tick(5_000);
    expect(lost).not.toHaveBeenCalled();
    tick(1_100);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(channel.connected).toBe(false);
    expect(sockets[0]!.closed).toBe(true);
    tick(600);
    expect(sockets).toHaveLength(2);
  });

  it('ne surveille pas un serveur qui n’a jamais répondu à un battement', () => {
    const { channel, tick } = beating();
    const lost = vi.fn();
    channel.on('disconnect', lost);
    tick(20_000);
    expect(lost).not.toHaveBeenCalled();
    expect(channel.connected).toBe(true);
  });

  it('un refus « Demande inconnue » d’un ancien serveur compte comme une réponse', () => {
    const { channel, sockets, tick } = beating();
    tick(2_000);
    const [sync] = sockets[0]!.requests();
    sockets[0]!.deliver(encodeFrame({ t: 'ack', id: sync!.id, r: { ok: false, error: 'Demande inconnue' } }));
    expect(channel.clock).toBeNull();
    // Le serveur répond à chaque battement : jamais perdu.
    for (let i = 0; i < 10; i++) {
      tick(2_000);
      const last = sockets[0]!.requests().at(-1)!;
      sockets[0]!.deliver(encodeFrame({ t: 'ack', id: last.id, r: { ok: false, error: 'Demande inconnue' } }));
    }
    expect(channel.connected).toBe(true);
  });
});
