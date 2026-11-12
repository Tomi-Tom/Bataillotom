import { describe, it, expect, vi } from 'vitest';
import { ChannelIO, type ShimSocket } from './channel-io.js';
import {
  decodeServerFrame,
  encodeFrame,
  NO_ACK,
  type ServerFrame,
} from '@bataillotom/engine';

/* ------------------------------------------------------------------ */
/* Outillage                                                           */
/* ------------------------------------------------------------------ */

/** Un transport de papier : il garde ce qu'on lui donne. */
function paper() {
  const sent: string[] = [];
  let closed = false;
  return {
    transport: {
      send: (data: string) => {
        sent.push(data);
      },
      close: () => {
        closed = true;
      },
    },
    frames: (): ServerFrame[] =>
      sent
        .map((raw) => decodeServerFrame(raw))
        .filter((frame): frame is ServerFrame => frame !== null),
    events: (name: string) =>
      sent
        .map((raw) => decodeServerFrame(raw))
        .filter((frame): frame is ServerFrame => frame !== null && frame.t === 'ev' && frame.e === name),
    closed: () => closed,
  };
}

/** Une façade avec un aiguillage déjà branché, et la socket vue par le jeu. */
function wired(attach: (socket: ShimSocket) => void) {
  const io = new ChannelIO();
  const seen: ShimSocket[] = [];
  io.on('connection', (socket) => {
    seen.push(socket);
    attach(socket);
  });
  return { io, seen };
}

/* ------------------------------------------------------------------ */
/* La surface imitée                                                   */
/* ------------------------------------------------------------------ */

describe('channel-io — la surface de Socket.IO', () => {
  it('annonce la connexion au câblage', () => {
    const { io, seen } = wired(() => undefined);
    const sheet = paper();
    io.attach(sheet.transport, '10.0.0.1');
    expect(seen).toHaveLength(1);
    expect(typeof seen[0]?.id).toBe('string');
  });

  it('donne à chaque connexion un identifiant distinct', () => {
    const { io, seen } = wired(() => undefined);
    io.attach(paper().transport, '');
    io.attach(paper().transport, '');
    expect(seen[0]?.id).not.toBe(seen[1]?.id);
  });

  it('offre un sac `data` que le gestionnaire peut remplir', () => {
    // `RoomManager` y range le code de la table et le siège : sans ce sac, pas
    // une seule action de jeu ne retrouve sa table.
    const { io, seen } = wired(() => undefined);
    io.attach(paper().transport, '');
    seen[0]!.data.roomCode = 'ABCD';
    expect(seen[0]!.data.roomCode).toBe('ABCD');
  });

  it('route une demande vers son gestionnaire, et rend l’accusé', () => {
    const sheet = paper();
    const { io } = wired((socket) => {
      socket.on('room:join', (payload: any, ack: any) => {
        ack({ ok: true, code: 'ABCD', seat: 0, view: null, token: 't' });
      });
    });
    const session = io.attach(sheet.transport, '');
    session.receive(encodeFrame({ t: 'req', id: 3, e: 'room:join', d: { roomCode: '' } }));

    const [frame] = sheet.frames();
    expect(frame).toEqual({
      t: 'ack',
      id: 3,
      r: { ok: true, code: 'ABCD', seat: 0, view: null, token: 't' },
    });
  });

  it('transmet la charge utile telle qu’elle est arrivée', () => {
    const seen: unknown[] = [];
    const { io } = wired((socket) => {
      socket.on('room:ready', (payload: any) => seen.push(payload));
    });
    const session = io.attach(paper().transport, '');
    session.receive(encodeFrame({ t: 'req', id: NO_ACK, e: 'room:ready', d: { ready: true } }));
    expect(seen).toEqual([{ ready: true }]);
  });

  it('n’accuse rien pour une demande qui n’attend pas de réponse', () => {
    // `game:pose` n'a pas d'accusé : en fabriquer un ferait répondre le serveur
    // à une question que personne n'a posée.
    const sheet = paper();
    const { io } = wired((socket) => {
      socket.on('game:pose', () => undefined);
    });
    const session = io.attach(sheet.transport, '');
    session.receive(encodeFrame({ t: 'req', id: NO_ACK, e: 'game:pose', d: {} }));
    expect(sheet.frames()).toHaveLength(0);
  });

  it('reste muet sur un évènement inconnu sans accusé', () => {
    const sheet = paper();
    const { io } = wired(() => undefined);
    const session = io.attach(sheet.transport, '');
    session.receive(encodeFrame({ t: 'req', id: NO_ACK, e: 'inconnu', d: {} }));
    expect(sheet.frames()).toHaveLength(0);
  });

  it('refuse poliment une demande numérotée qu’il ne connaît pas', () => {
    const sheet = paper();
    const { io } = wired(() => undefined);
    const session = io.attach(sheet.transport, '');
    session.receive(encodeFrame({ t: 'req', id: 9, e: 'inconnu', d: {} }));
    expect(sheet.frames()).toEqual([{ t: 'ack', id: 9, r: { ok: false, error: 'Demande inconnue' } }]);
  });

  it('ignore un cadre illisible sans couper la connexion', () => {
    const sheet = paper();
    const { io } = wired(() => undefined);
    const session = io.attach(sheet.transport, '');
    expect(() => session.receive('}{')).not.toThrow();
    expect(sheet.closed()).toBe(false);
  });

  it('ne laisse pas une exception imprévue abattre la connexion', () => {
    const sheet = paper();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { io } = wired((socket) => {
      socket.on('room:join', () => {
        throw new Error('boum');
      });
    });
    const session = io.attach(sheet.transport, '');
    expect(() => {
      session.receive(encodeFrame({ t: 'req', id: 1, e: 'room:join', d: {} }));
    }).not.toThrow();
    const [frame] = sheet.frames();
    expect(frame).toEqual({
      t: 'ack',
      id: 1,
      r: { ok: false, error: 'Une erreur inattendue est survenue' },
    });
    expect(sheet.closed()).toBe(false);
    spy.mockRestore();
  });
});

/* ------------------------------------------------------------------ */
/* L'émission ciblée                                                   */
/* ------------------------------------------------------------------ */

describe('channel-io — `io.to(cible).emit`', () => {
  it('atteint une connexion par son identifiant', () => {
    const sheet = paper();
    const { io, seen } = wired(() => undefined);
    io.attach(sheet.transport, '');
    io.to(seen[0]!.id).emit('room:state', { code: 'ABCD' });
    expect(sheet.events('room:state')).toEqual([
      { t: 'ev', e: 'room:state', d: { code: 'ABCD' } },
    ]);
  });

  it('atteint toute une salle', () => {
    const a = paper();
    const b = paper();
    const { io, seen } = wired(() => undefined);
    io.attach(a.transport, '');
    io.attach(b.transport, '');
    seen[0]!.join('ABCD');
    seen[1]!.join('ABCD');
    io.to('ABCD').emit('notice', { message: 'salut', tone: 'info' });
    expect(a.events('notice')).toHaveLength(1);
    expect(b.events('notice')).toHaveLength(1);
  });

  it('ne parle plus à qui a quitté la salle', () => {
    const a = paper();
    const b = paper();
    const { io, seen } = wired(() => undefined);
    io.attach(a.transport, '');
    io.attach(b.transport, '');
    seen[0]!.join('ABCD');
    seen[1]!.join('ABCD');
    seen[1]!.leave('ABCD');
    io.to('ABCD').emit('notice', { message: 'salut', tone: 'info' });
    expect(a.events('notice')).toHaveLength(1);
    expect(b.events('notice')).toHaveLength(0);
  });

  it('n’a rien à dire à une cible inconnue', () => {
    const { io } = wired(() => undefined);
    expect(() => io.to('nulle-part').emit('notice', {})).not.toThrow();
  });

  it('laisse une socket s’adresser à elle-même', () => {
    const sheet = paper();
    const { io, seen } = wired(() => undefined);
    io.attach(sheet.transport, '');
    seen[0]!.emit('kicked', { reason: 'triche' });
    expect(sheet.events('kicked')).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
/* La fermeture                                                        */
/* ------------------------------------------------------------------ */

describe('channel-io — fermeture', () => {
  it('prévient le câblage, en dernier', () => {
    // En dernier, parce que le gestionnaire va diffuser aux sièges restants et
    // que cette connexion ne doit plus en faire partie.
    const sheet = paper();
    let membersAtBye = -1;
    const { io, seen } = wired((socket) => {
      socket.on('disconnect', () => {
        membersAtBye = io.clientsCount;
      });
    });
    io.attach(sheet.transport, '');
    expect(io.clientsCount).toBe(1);
    seen[0]!.disconnect();
    expect(membersAtBye).toBe(0);
    expect(io.clientsCount).toBe(0);
    expect(sheet.closed()).toBe(true);
  });

  it('ne prévient qu’une fois, même sur double fermeture', () => {
    const byes: number[] = [];
    const { io } = wired((socket) => {
      socket.on('disconnect', () => byes.push(1));
    });
    const session = io.attach(paper().transport, '');
    session.close();
    session.close();
    expect(byes).toHaveLength(1);
  });

  it('ne route plus rien après la fermeture', () => {
    const sheet = paper();
    const seen: unknown[] = [];
    const { io } = wired((socket) => {
      socket.on('game:pose', () => seen.push(1));
    });
    const session = io.attach(sheet.transport, '');
    session.close();
    session.receive(encodeFrame({ t: 'req', id: NO_ACK, e: 'game:pose', d: {} }));
    expect(seen).toHaveLength(0);
  });

  it('sort la connexion de toutes ses salles', () => {
    const a = paper();
    const b = paper();
    const { io, seen } = wired(() => undefined);
    const first = io.attach(a.transport, '');
    io.attach(b.transport, '');
    seen[0]!.join('ABCD');
    seen[1]!.join('ABCD');
    first.close();
    io.to('ABCD').emit('notice', { message: 'x', tone: 'info' });
    expect(a.events('notice')).toHaveLength(0);
    expect(b.events('notice')).toHaveLength(1);
  });
});

describe('ChannelIO — battement de cœur', () => {
  function clocked() {
    let now = 0;
    const jobs: { at: number; run: () => void; dead: boolean }[] = [];
    const timers = {
      set: (run: () => void, delay: number) => {
        const job = { at: now + delay, run, dead: false };
        jobs.push(job);
        return job;
      },
      clear: (handle: unknown) => {
        (handle as { dead: boolean }).dead = true;
      },
    };
    const advance = (ms: number): void => {
      const end = now + ms;
      for (;;) {
        const next = jobs.filter((j) => !j.dead && j.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        next.dead = true;
        now = next.at;
        next.run();
      }
      now = end;
    };
    const io = new ChannelIO({ now: () => now, timers });
    return { io, advance };
  }

  function wire(io: ChannelIO) {
    const closed = { value: false };
    let bye = 0;
    io.on('connection', (socket) => {
      socket.on('clock:sync', (_payload, ack) => ack({ ok: true }));
      socket.on('disconnect', () => {
        bye += 1;
      });
    });
    const session = io.attach({ send: () => undefined, close: () => (closed.value = true) }, '');
    return { session, closed, byes: () => bye };
  }

  const sync = (id: number) => encodeFrame({ t: 'req', id, e: 'clock:sync', d: { c: 0 } });

  it('ferme un client qui battait et se tait 5 s : son siège passe absent', () => {
    const { io, advance } = clocked();
    const { session, closed, byes } = wire(io);
    session.receive(sync(1));
    advance(2_000);
    session.receive(sync(2));
    advance(5_000);
    expect(closed.value).toBe(false);
    advance(1_100);
    expect(closed.value).toBe(true);
    expect(byes()).toBe(1);
    expect(io.clientsCount).toBe(0);
  });

  it('garde un client qui bat régulièrement', () => {
    const { io, advance } = clocked();
    const { session, closed } = wire(io);
    for (let i = 1; i <= 20; i++) {
      session.receive(sync(i));
      advance(2_000);
    }
    expect(closed.value).toBe(false);
  });

  it('ne ferme jamais un ancien client qui ne bat pas', () => {
    const { io, advance } = clocked();
    const { closed } = wire(io);
    advance(60_000);
    expect(closed.value).toBe(false);
  });
});
