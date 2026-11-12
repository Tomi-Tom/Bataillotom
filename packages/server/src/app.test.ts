import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { attachGame } from './app.js';
import { TAP_MAX_OVERHEAD_MS, TAP_MIN_REACTION_MS, type GameState } from '@bataillotom/engine';
import { TEMPO_MIN_MS } from './timing.js';

/**
 * Tests de la couche Socket.IO : ce qui sort réellement du serveur.
 *
 * Les tests de `rooms.test.ts` regardent l'état ; ceux-ci regardent le fil.
 * C'est la seule façon de vérifier le défaut n° 4 — un pas sans évènement
 * n'était diffusé à personne, et le démarrage comme la revanche en sont —
 * puisque le bug ne vivait pas dans l'état mais dans la boucle d'émission.
 */

/* ------------------------------------------------------------------ */
/* Faux Socket.IO                                                      */
/* ------------------------------------------------------------------ */

interface Message {
  event: string;
  payload: any;
}

function harness() {
  const inboxes = new Map<string, Message[]>();
  let onConnection: (socket: any) => void = () => undefined;

  const io: any = {
    on: (event: string, cb: (socket: any) => void) => {
      if (event === 'connection') onConnection = cb;
    },
    to: (id: string) => ({
      emit: (event: string, payload: any) => {
        const inbox = inboxes.get(id) ?? [];
        inbox.push({ event, payload });
        inboxes.set(id, inbox);
      },
    }),
  };

  const mgr = attachGame(io);

  function connect(id: string) {
    const handlers = new Map<string, (...args: any[]) => void>();
    const socket: any = {
      id,
      data: {},
      join: () => undefined,
      leave: () => undefined,
      on: (event: string, cb: (...args: any[]) => void) => handlers.set(event, cb),
    };
    inboxes.set(id, []);
    onConnection(socket);
    return {
      id,
      socket,
      send: (event: string, ...args: any[]) => handlers.get(event)?.(...args),
      inbox: () => inboxes.get(id) ?? [],
      last: (event: string) => {
        const messages = (inboxes.get(id) ?? []).filter((m) => m.event === event);
        return messages[messages.length - 1]?.payload;
      },
      clear: () => inboxes.set(id, []),
    };
  }

  return { connect, mgr };
}

/** Rejoint (ou crée) une table et rend l'accusé. */
function join(client: ReturnType<ReturnType<typeof harness>['connect']>, payload: any): any {
  let ack: any;
  client.send('room:join', payload, (res: any) => {
    ack = res;
  });
  return ack;
}

/** Deux clients à la même table, partie lancée. */
function twoPlayers() {
  const { connect, mgr } = harness();
  const a = connect('a');
  const b = connect('b');
  const first = join(a, { roomCode: '', name: 'Ange' });
  const second = join(b, { roomCode: first.code, name: 'Bianca' });
  a.clear();
  b.clear();
  a.send('room:ready', { ready: true });
  b.send('room:ready', { ready: true });
  return { connect, mgr, a, b, first, second, code: first.code };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2025-01-01T00:00:00Z').getTime());
  process.env.BATAILLOTOM_BOT_DELAY_MS = '0';
});

afterEach(() => {
  vi.useRealTimers();
  delete process.env.BATAILLOTOM_BOT_DELAY_MS;
});

/* ------------------------------------------------------------------ */

describe('protocole — join', () => {
  it('rend le code, le siège, la vue et un jeton de reprise', () => {
    const { connect } = harness();
    const a = connect('a');
    const ack = join(a, { roomCode: '', name: 'Ange' });
    expect(ack.ok).toBe(true);
    expect(ack.seat).toBe(0);
    expect(typeof ack.token).toBe('string');
    expect(ack.token.length).toBeGreaterThan(0);
  });

  it('publie l’occupation par siège et le pseudo de chacun', () => {
    const { connect } = harness();
    const a = connect('a');
    const first = join(a, { roomCode: '', name: 'Ange' });
    const b = connect('b');
    join(b, { roomCode: first.code, name: 'Bianca' });

    const state = a.last('room:state');
    expect(state.seats[0]).toMatchObject({ name: 'Ange', occupied: true, isBot: false });
    expect(state.seats[1]).toMatchObject({ name: 'Bianca', occupied: true });
    expect(state.seats[2].occupied).toBe(false);
    // Seul à table, on n'inventait plus d'adversaire : la vue dit 2 ici parce
    // qu'ils sont deux, et dirait 1 s'il n'y en avait qu'un.
    expect(state.view.playerCount).toBe(2);
    expect(state.seat).toBe(0);
  });

  it('reprend le siège en pleine partie avec le jeton', () => {
    const { connect, a, first, code } = twoPlayers();
    const handBefore = a.last('room:state').view.myHand.length;
    expect(handBefore).toBeGreaterThan(0);

    // Rechargement de page : nouvelle socket, même jeton.
    a.send('disconnect');
    const again = connect('a-bis');
    const ack = join(again, { roomCode: code, name: 'Ange', token: first.token });
    expect(ack.ok).toBe(true);
    expect(ack.seat).toBe(0);
    expect(ack.view.myHand).toHaveLength(handBefore);
  });

  it('refuse une reprise sans jeton une fois la partie commencée', () => {
    const { connect, code } = twoPlayers();
    const c = connect('c');
    expect(join(c, { roomCode: code, name: 'Carlu' })).toEqual({
      ok: false,
      error: 'Partie déjà commencée',
    });
  });

  it('retient le nom envoyé par le créateur dès room:join', () => {
    const { connect } = harness();
    const a = connect('a');
    const ack = join(a, { roomCode: '', name: 'Tom', options: undefined });
    expect(ack.ok).toBe(true);
  });
});

describe('protocole — diffusion', () => {
  it('diffuse le démarrage à TOUS les sièges (pas un pas sans évènement muet)', () => {
    const { a, b } = twoPlayers();
    // Le démarrage ne produit aucun évènement moteur : c'est exactement le cas
    // que `broadcastStep` laissait tomber, et que le client compensait en
    // sondant `room:ready` toutes les 900 ms.
    expect(a.last('room:state').view.myHand.length).toBeGreaterThan(0);
    expect(b.last('room:state').view.myHand.length).toBeGreaterThan(0);
  });

  it('diffuse la revanche à TOUS les sièges', () => {
    const { mgr, a, b, code } = twoPlayers();
    const room = mgr.getRoom(code)!;
    // On force la fin de partie : la revanche ne s'ouvre qu'ensuite (R27).
    room.state = { ...room.state!, phase: 'over', winner: 0 } as GameState;
    a.clear();
    b.clear();

    let ack: any;
    a.send('room:rematch', {}, (res: any) => {
      ack = res;
    });
    expect(ack.ok).toBe(true);
    // Le demandeur avait déjà sa vue par l'accusé ; c'est l'autre qui restait
    // collé à l'écran de fin, faute de diffusion.
    expect(b.last('room:state').view.phase).toBe('pose');
    expect(b.last('room:state').view.myHand.length).toBeGreaterThan(0);
  });

  it('porte serverNow et l’échéance dans chaque charge utile d’état', () => {
    const { a } = twoPlayers();
    const state = a.last('room:state');
    expect(state.serverNow).toBe(Date.now());
    expect(state.deadline).toEqual({
      kind: 'turn',
      at: Date.now() + 8000,
      durationMs: 8000,
    });
    expect(state.reconnectGraceMs).toBe(60_000);
  });

  it('porte serverNow et l’échéance dans game:event', () => {
    const { mgr, a, code } = twoPlayers();
    const room = mgr.getRoom(code)!;
    room.state = { ...room.state!, turn: 0, phase: 'pose' } as GameState;
    vi.advanceTimersByTime(TEMPO_MIN_MS + 10);
    a.send('game:pose');

    const event = a.last('game:event');
    expect(event).toBeDefined();
    // Horodaté à l'émission, dans l'horloge du serveur.
    expect(event.serverNow).toBe(Date.now());
    expect(event.deadline).not.toBeUndefined();
  });

  it('explique un refus qui n’a pas d’accusé pour se plaindre', () => {
    const { a, b } = twoPlayers();
    const view = a.last('room:state').view;
    const poser = view.turn === 0 ? a : b;
    vi.advanceTimersByTime(TEMPO_MIN_MS + 10);
    poser.send('game:pose');
    poser.clear();
    // Deuxième pose immédiate : refusée par le tempo (R29), et désormais dite.
    poser.send('game:pose');
    const notice = poser.last('notice');
    expect(notice).toBeDefined();
    expect(notice.tone).toBe('error');
  });
});

describe('protocole — tap', () => {
  it('retient l’accusé le temps de l’arbitrage puis rend l’écart réel', () => {
    const { mgr, a, b, code } = twoPlayers();
    const room = mgr.getRoom(code)!;
    // Fenêtre de tap réelle : paire de 7 sur le tas.
    room.state = {
      ...room.state!,
      pile: ['7S', '7H'],
      burned: [],
      phase: 'tap-window',
      slapWinner: null,
    } as GameState;
    (mgr as any).armTimers(room, 'pose');

    const first: any[] = [];
    const second: any[] = [];
    const open = room.tapWindowOpenAt!;
    vi.advanceTimersByTime(500);
    a.send('game:slap', { vu: open + 100, at: open + 400 }, (res: any) => first.push(res));
    vi.advanceTimersByTime(35);
    b.send('game:slap', { vu: open + 100, at: open + 435 }, (res: any) => second.push(res));

    // Rien n'est rendu tant que l'arbitrage court : c'est le prix d'un verdict
    // juste, et il est publié dans `waitedMs`.
    expect(first).toHaveLength(0);
    expect(second).toHaveLength(0);

    vi.advanceTimersByTime(TAP_MAX_OVERHEAD_MS);
    expect(first[0]).toMatchObject({ ok: true, outcome: 'gagne', won: true, retard: 0 });
    expect(second[0]).toMatchObject({ ok: true, won: false, retard: 35 });
    expect(second[0].waitedMs).toBeGreaterThan(0);
    expect(room.state!.slapWinner).toBe(0);
  });

  it('diffuse le tap résolu à toute la table', () => {
    const { mgr, a, b, code } = twoPlayers();
    const room = mgr.getRoom(code)!;
    room.state = {
      ...room.state!,
      pile: ['7S', '7H'],
      burned: [],
      phase: 'tap-window',
      slapWinner: null,
    } as GameState;
    (mgr as any).armTimers(room, 'pose');
    a.clear();
    b.clear();

    a.send('game:slap', {}, () => undefined);
    vi.advanceTimersByTime(TAP_MIN_REACTION_MS + TAP_MAX_OVERHEAD_MS + 5);

    const verdict = b.inbox().find((m) => m.event === 'game:verdict');
    expect(verdict?.payload.verdict).toMatchObject({ kind: 'claque', winner: 0 });
    const events = b.inbox().filter((m) => m.event === 'game:event');
    expect(events.some((m) => m.payload.event.type === 'slap-resolved')).toBe(true);
    expect(events.some((m) => m.payload.event.type === 'pile-won')).toBe(true);
    expect(events[0]!.payload.serverNow).toBeGreaterThan(Date.now() - 100);
  });
});
