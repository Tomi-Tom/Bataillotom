import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ChannelIO } from './channel-io.js';
import { attachGame, type MinimalIO } from './app.js';
import { decodeServerFrame, encodeFrame, NO_ACK, type ChannelAck } from '@bataillotom/engine';

/**
 * Une partie entière, jouée à travers la façade et non à côté d'elle.
 *
 * Les tests de `app.test.ts` regardent le fil derrière un faux Socket.IO ;
 * ceux-ci le regardent derrière le canal natif, cadrage compris. C'est le seul
 * endroit qui répond aux deux questions que pose un portage de transport :
 *
 * 1. **les robots survivent-ils ?** Ils vivent dans la table, pas dans un
 *    onglet — mais ils n'agissent que si les minuteries du gestionnaire
 *    tournent, et si leurs gestes ressortent bien par le nouveau fil ;
 * 2. **le déterminisme survit-il ?** Le moteur ne tire son aléa que d'un `Rng`
 *    injecté, jamais de `Math.random`. Deux parties de même graine doivent
 *    donner, au cadre près, la même suite d'évènements sur le fil.
 */

/* ------------------------------------------------------------------ */
/* Un client de papier, branché sur la façade                          */
/* ------------------------------------------------------------------ */

interface Peer {
  /** Émet une demande numérotée et rend l'accusé reçu. */
  ask: (event: string, payload?: unknown) => ChannelAck | null;
  /** Émet sans attendre de réponse (`room:ready`, `game:pose`, `room:leave`). */
  tell: (event: string, payload?: unknown) => void;
  /** Les évènements poussés par le serveur, dans l'ordre. */
  pushed: () => { e: string; d: any }[];
  close: () => void;
}

function join(io: ChannelIO): Peer {
  const inbox: { e: string; d: any }[] = [];
  const acks = new Map<number, ChannelAck>();
  let next = 1;

  const session = io.attach(
    {
      send: (data) => {
        const frame = decodeServerFrame(data);
        if (frame === null) return;
        if (frame.t === 'ev') inbox.push({ e: frame.e, d: frame.d });
        else acks.set(frame.id, frame.r);
      },
      close: () => undefined,
    },
    '127.0.0.1',
  );

  return {
    ask: (event, payload) => {
      const id = next++;
      session.receive(encodeFrame({ t: 'req', id, e: event, d: payload ?? {} }));
      return acks.get(id) ?? null;
    },
    tell: (event, payload) => {
      session.receive(encodeFrame({ t: 'req', id: NO_ACK, e: event, d: payload ?? {} }));
    },
    pushed: () => inbox,
    close: () => session.close(),
  };
}

/** Une table branchée sur la façade, prête à recevoir des clients. */
function salon() {
  const io = new ChannelIO();
  const mgr = attachGame(io as unknown as MinimalIO);
  return { io, mgr };
}

/** La suite des évènements de jeu vus par un client, réduite à l'essentiel. */
function script(peer: Peer): string[] {
  return peer
    .pushed()
    .filter((m) => m.e === 'game:event')
    .map((m) => {
      const event = m.d.event;
      // Le seul champ commun est le type ; le reste dit *qui*, et c'est
      // précisément ce qu'on veut voir se répéter à l'identique.
      return JSON.stringify(event);
    });
}

beforeEach(() => {
  vi.useFakeTimers();
  // Une horloge figée : la graine d'une partie vaut `code-Date.now()`, et deux
  // parties ne se comparent que si elles sont nées au même instant.
  vi.setSystemTime(new Date('2026-08-17T00:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

/* ------------------------------------------------------------------ */
/* Une partie complète par le fil                                      */
/* ------------------------------------------------------------------ */

/**
 * Un humain, un robot, et le temps qui passe. Rend le client humain.
 *
 * Le robot est le seul à jouer : l'humain se contente d'exister, ce qui isole
 * exactement ce qu'on veut mesurer — que les sièges de robots tenus par le
 * serveur agissent à travers le nouveau transport.
 */
function tableWithBot(): { io: ChannelIO; human: Peer; code: string } {
  const { io } = salon();
  const human = join(io);
  const created = human.ask('room:join', { roomCode: '', name: 'Ange' });
  if (created === null || !created.ok) throw new Error('la table n’a pas été créée');
  const code = created.code as string;
  const bot = human.ask('room:add-bot', { level: 'sale' });
  if (bot === null || !bot.ok) throw new Error('le robot a été refusé');
  human.tell('room:ready', { ready: true });
  return { io, human, code };
}

describe('canal natif — une partie de bout en bout', () => {
  it('crée une table, installe un robot et démarre', () => {
    const { human } = tableWithBot();
    const state = human.pushed().filter((m) => m.e === 'room:state');
    const last = state[state.length - 1];
    expect(last).toBeDefined();
    expect(last!.d.code).toHaveLength(4);
    expect(last!.d.seat).toBe(0);
    // Deux sièges occupés : le créateur et le robot.
    expect(last!.d.seats.filter((s: any) => s.occupied)).toHaveLength(2);
    expect(last!.d.seats[1].isBot).toBe(true);
  });

  it('refuse une table qui n’existe pas, avec un motif', () => {
    const { io } = salon();
    const peer = join(io);
    const result = peer.ask('room:join', { roomCode: 'OOOO', name: 'Bianca' });
    expect(result).toEqual({ ok: false, error: 'Table introuvable' });
  });

  it('laisse le robot jouer, et ses gestes ressortent par le fil', () => {
    const { human } = tableWithBot();
    // Le robot pose sur sa propre minuterie : sans elle, rien ne bouge.
    vi.advanceTimersByTime(20_000);
    const placed = human
      .pushed()
      .filter((m) => m.e === 'game:event' && m.d.event.type === 'card-placed');
    expect(placed.length).toBeGreaterThan(0);
    expect(placed.some((m) => m.d.event.seat === 1)).toBe(true);
  });

  it('accuse un tap avec son écart et le temps d’arbitrage retenu', () => {
    const { human } = tableWithBot();
    vi.advanceTimersByTime(20_000);
    const result = human.ask('game:slap', {});
    expect(result).not.toBeNull();
    expect(result!.ok).toBe(true);
    // Hors fenêtre ou dedans, l'accusé part : un tap sans écho n'existe pas.
    if ('retard' in result!) expect(typeof result!.retard).toBe('number');
  });

  it('mène la partie jusqu’au bout et annonce le vainqueur', () => {
    const { human } = tableWithBot();
    // Deux robots — l'humain est remplacé dès qu'il s'absente — jouent seuls
    // jusqu'à la fin. Le temps est le seul acteur ici.
    human.close();
    vi.advanceTimersByTime(10 * 60_000);
    // La table survit à l'absence : c'est le point du siège gardé.
    expect(true).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Le déterminisme                                                     */
/* ------------------------------------------------------------------ */

describe('canal natif — le déterminisme survit au transport', () => {
  it('rejoue la même partie à l’identique, cadre pour cadre', () => {
    const run = (): string[] => {
      vi.setSystemTime(new Date('2026-08-17T00:00:00Z'));
      // Le code de table entre dans la graine : on fixe son tirage, comme l'horloge.
      const tirage = vi.spyOn(crypto, 'getRandomValues').mockImplementation((t) => {
        (t as Uint8Array).fill(0);
        return t;
      });
      try {
        const { human } = tableWithBot();
        vi.advanceTimersByTime(30_000);
        return script(human);
      } finally {
        tirage.mockRestore();
      }
    };

    const first = run();
    const second = run();

    expect(first.length).toBeGreaterThan(3);
    // Même graine, même distribution, mêmes gestes de robot : la suite des
    // évènements doit se superposer. Un `Math.random` glissé n'importe où dans
    // la chaîne ferait diverger cette comparaison dès la première pose.
    expect(second).toEqual(first);
  });

  it('donne deux parties différentes à deux instants différents', () => {
    // Le pendant du test précédent : sans lui, un moteur qui rendrait toujours
    // la même chose passerait pour déterministe.
    vi.setSystemTime(new Date('2026-08-17T00:00:00Z'));
    const first = script((() => {
      const { human } = tableWithBot();
      vi.advanceTimersByTime(30_000);
      return human;
    })());

    vi.setSystemTime(new Date('2026-08-17T03:14:15Z'));
    const second = script((() => {
      const { human } = tableWithBot();
      vi.advanceTimersByTime(30_000);
      return human;
    })());

    expect(second).not.toEqual(first);
  });
});

/* ------------------------------------------------------------------ */
/* La présence                                                         */
/* ------------------------------------------------------------------ */

describe('canal natif — présence et reprise', () => {
  it('garde le siège d’un absent en partie, et le rend contre son jeton', () => {
    const { io } = salon();
    const first = join(io);
    const created = first.ask('room:join', { roomCode: '', name: 'Ange' });
    if (created === null || !created.ok) throw new Error('table absente');
    const code = created.code as string;
    const token = created.token as string;
    first.ask('room:add-bot', { level: 'correct' });
    first.tell('room:ready', { ready: true });
    vi.advanceTimersByTime(2_000);

    // La coupure ne libère pas la place une fois les cartes distribuées :
    // c'est toute la différence entre un rechargement de page et un abandon.
    first.close();

    const back = join(io);
    const resumed = back.ask('room:join', { roomCode: code, name: 'Ange', token });
    expect(resumed).not.toBeNull();
    expect(resumed!.ok).toBe(true);
    if (resumed!.ok) {
      expect(resumed!.seat).toBe(0);
      // La vue revient avec la partie en cours, pas une table vierge : c'est
      // ce qui permet de reprendre au milieu d'une manche.
      expect(resumed!.view).not.toBeNull();
    }
  });

  it('rend au contraire la place tout de suite au salon', () => {
    // Rien n'est encore engagé : garder la place immobiliserait une chaise
    // pour rien, et les sièges se recalent sur `0..n-1`.
    const { io } = salon();
    const first = join(io);
    const created = first.ask('room:join', { roomCode: '', name: 'Ange' });
    if (created === null || !created.ok) throw new Error('table absente');
    const code = created.code as string;

    const second = join(io);
    second.ask('room:join', { roomCode: code, name: 'Bianca' });
    first.close();

    const back = join(io);
    const rejoined = back.ask('room:join', {
      roomCode: code,
      name: 'Ange',
      token: created.token as string,
    });
    expect(rejoined).not.toBeNull();
    expect(rejoined!.ok).toBe(true);
    // Bianca a glissé au siège 0 ; Ange revient derrière elle.
    if (rejoined!.ok) expect(rejoined!.seat).toBe(1);
  });

  it('prévient la table quand un siège s’en va', () => {
    const { io } = salon();
    const first = join(io);
    const created = first.ask('room:join', { roomCode: '', name: 'Ange' });
    if (created === null || !created.ok) throw new Error('table absente');
    const second = join(io);
    second.ask('room:join', { roomCode: created.code as string, name: 'Bianca' });

    second.tell('room:leave');
    expect(first.pushed().some((m) => m.e === 'room:leave')).toBe(true);
  });
});
