import { describe, expect, it } from 'vitest';

import {
  DEFAULT_OPTIONS,
  createGame,
  createSeededRng,
  viewFor,
  type Card,
  type GameEvent,
  type GameState,
  type GameView,
} from '@bataillotom/engine';

import { HOLD, QUEUE_MAX_LAG_MS, REDUCED_TEMPO } from '../anim/tokens.js';
import {
  createDisplayQueue,
  expand,
  truthStage,
  type Beat,
  type EventPayload,
  type Scheduler,
} from './queue.js';

const base: GameState = createGame(
  { playerCount: 3, options: DEFAULT_OPTIONS, seed: 'test' },
  createSeededRng(7),
);

function viewWith(patch: Partial<GameState>): GameView {
  return viewFor({ ...base, ...patch }, 0);
}

const PAIR: readonly Card[] = ['8S', '10D', '10C'];

const armedView = viewWith({ pile: PAIR, phase: 'tap-window' });
const emptyView = viewWith({ pile: [], phase: 'pose' });

const payload = (event: GameEvent, view: GameView): EventPayload => ({ event, view });

describe('la scène de repos', () => {
  /**
   * `armed` n'est peuplé que si le serveur a effectivement ouvert la fenêtre.
   * Toute aide qui signalerait un déclencheur avant lui serait un bot déguisé
   * en interface, et détruirait le jeu.
   */
  it('n’allume rien tant que la fenêtre n’est pas ouverte', () => {
    const stage = truthStage(viewWith({ pile: PAIR, phase: 'pose' }));
    expect(stage.armed).toEqual([]);
    expect(stage.armedLabel).toBeNull();
  });

  it('éclaire la paire dès que la fenêtre est ouverte', () => {
    const stage = truthStage(armedView);
    expect(stage.armed).toEqual([1, 2]);
    expect(stage.armedLabel).toBe('Paire');
  });
});

describe('expand', () => {
  it('termine toujours par un battement de clôture qui recale sur la vérité', () => {
    const beats = expand(payload({ type: 'turn-passed', seat: 1 }, emptyView));
    const last = beats.at(-1);
    expect(last?.event).toBeNull();
    expect(last?.hold).toBe(0);
    expect(last?.patch.pile).toEqual([]);
  });

  /**
   * L'évènement le plus fréquent du jeu : 150 à 400 fois par partie. À 300 ms
   * la pose, on regarderait tomber des cartes pendant deux minutes.
   */
  it('laisse filer la carte posée sous 110 ms', () => {
    const view = viewWith({ pile: PAIR, phase: 'pose' });
    const beats = expand(payload({ type: 'card-placed', seat: 1, card: '10C' }, view));
    expect(beats[0]?.hold).toBe(HOLD['card-placed']);
    expect(beats[0]?.hold).toBeLessThanOrEqual(110);
    expect(beats[0]?.patch.drop).toEqual({ seat: 1, card: '10C', key: expect.any(Number) as number });
  });

  it('n’anime pas une carte qui n’est plus sur le dessus', () => {
    const beats = expand(payload({ type: 'card-placed', seat: 1, card: '7H' }, armedView));
    expect(beats[0]?.patch.drop).toBeNull();
  });

  it('n’allume pas le déclencheur au battement de la pose', () => {
    const beats = expand(payload({ type: 'card-placed', seat: 1, card: '10C' }, armedView));
    expect(beats[0]?.patch.armed).toEqual([]);
  });

  /**
   * LE battement du jeu. Avant ce travail, une fenêtre de tap a été mesurée
   * visible **21 millisecondes** à l'écran. Le déclencheur a droit au plafond.
   */
  it('tient le déclencheur à l’écran, et n’éclaire que ses cartes', () => {
    const beats = expand(
      payload({ type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] }, armedView),
    );
    expect(beats[0]?.hold).toBe(HOLD['trigger-revealed']);
    expect(beats[0]?.hold).toBe(320);
    expect(beats[0]?.patch.armed).toEqual([1, 2]);
    expect(beats[0]?.patch.armedLabel).toBe('Paire');
  });

  /**
   * Le tas est déjà vide côté serveur quand la révélation arrive — c'est le
   * cœur du bug d'origine. Le récit doit quand même montrer les cartes.
   */
  it('montre les cartes du déclencheur même si le tas est déjà vidé', () => {
    const beats = expand(
      payload(
        { type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] },
        viewWith({ pile: [], phase: 'pose' }),
      ),
    );
    expect(beats[0]?.patch.pile).toEqual(['10D', '10C']);
    expect(beats[0]?.patch.armed?.length).toBe(2);
  });

  it('met en scène le vol du tas vers son gagnant', () => {
    const beats = expand(payload({ type: 'pile-won', winner: 2, count: 14 }, emptyView));
    expect(beats[0]?.patch.capture).toMatchObject({ winner: 2, count: 14 });
    expect(beats[0]?.patch.lastWinner).toBe(2);
  });

  it('ne met pas en scène le passage de main', () => {
    const beats = expand(payload({ type: 'turn-passed', seat: 2 }, emptyView));
    expect(beats[0]?.hold).toBe(0);
    expect(beats[0]?.patch).toEqual({});
  });

  it('accorde à la fin de partie la seule exception au plafond', () => {
    const beats = expand(payload({ type: 'game-over', winner: 0 }, viewWith({ phase: 'over', winner: 0 })));
    expect(beats[0]?.hold).toBe(1600);
  });

  /**
   * Moins de mouvement : on pose au lieu d'animer. Aucune étape n'est retirée
   * — l'ordre des évènements est une information — et aucun battement porteur
   * ne tombe à zéro.
   */
  it('comprime le tempo sans supprimer d’étape', () => {
    const event: GameEvent = { type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] };
    const plein = expand(payload(event, armedView));
    const reduit = expand(payload(event, armedView), REDUCED_TEMPO);
    expect(reduit).toHaveLength(plein.length);
    expect(reduit[0]?.hold).toBeGreaterThan(0);
    expect(reduit[0]?.hold).toBeLessThan(plein[0]?.hold ?? 0);
  });
});

/* ------------------------------------------------------------------ */

/** Planificateur manuel : on avance le temps à la main, sans horloge réelle. */
function manualScheduler() {
  const queued: (() => void)[] = [];
  const holds: number[] = [];
  const schedule: Scheduler = (run, ms) => {
    queued.push(run);
    holds.push(ms);
    return () => {
      const index = queued.indexOf(run);
      if (index >= 0) {
        queued.splice(index, 1);
        holds.splice(index, 1);
      }
    };
  };
  const tick = (): void => {
    const run = queued.shift();
    holds.shift();
    run?.();
  };
  return { schedule, tick, pending: () => queued.length, holds };
}

function recordingSink() {
  const truths: GameView[] = [];
  const played: Beat[] = [];
  const lagging: boolean[] = [];
  return {
    truths,
    played,
    lagging,
    sink: {
      applyTruth: (view: GameView) => void truths.push(view),
      playBeat: (beat: Beat) => void played.push(beat),
      setLagging: (value: boolean) => void lagging.push(value),
    },
  };
}

describe('la file à deux canaux', () => {
  /**
   * L'invariant du fichier : la vérité ne se met jamais en attente derrière un
   * récit. C'est ce qui décide de ce que le joueur PEUT faire.
   */
  it('pose la vérité avant de jouer le moindre battement', () => {
    const clock = manualScheduler();
    const { truths, played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule });

    queue.push(payload({ type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] }, armedView));
    expect(truths).toHaveLength(1);
    expect(truths[0]).toBe(armedView);
    expect(played[0]?.event?.type).toBe('trigger-revealed');
  });

  it('applique la vérité de chaque charge utile même quand le récit traîne', () => {
    const clock = manualScheduler();
    const { truths, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule });

    queue.push(payload({ type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] }, armedView));
    queue.push(payload({ type: 'slap-resolved', winner: 1, retard: [0, 0, 0] }, emptyView));
    expect(truths).toHaveLength(2);
    expect(truths[1]).toBe(emptyView);
  });

  it('joue les battements l’un après l’autre, au rythme donné', () => {
    const clock = manualScheduler();
    const { played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule });

    queue.push(payload({ type: 'card-placed', seat: 1, card: '10C' }, armedView));
    expect(played).toHaveLength(1);
    expect(clock.holds[0]).toBe(HOLD['card-placed']);

    clock.tick();
    expect(played).toHaveLength(2);
    expect(played[1]?.event).toBeNull();
  });

  /**
   * Le scénario exact de l'audit : la résolution arrive alors que le
   * déclencheur vient d'être révélé. Le récit doit **d'abord** finir de
   * montrer la paire ; la vérité, elle, est déjà passée à la suite.
   */
  it('ne laisse pas la résolution effacer le déclencheur qu’on n’a pas eu le temps de lire', () => {
    const clock = manualScheduler();
    const { played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule });

    queue.push(payload({ type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] }, armedView));
    queue.push(payload({ type: 'slap-resolved', winner: 1, retard: [0, 0, 0] }, emptyView));

    // Un seul battement joué : la paire est encore à l'écran.
    expect(played).toHaveLength(1);
    expect(played[0]?.patch.armed).toEqual([1, 2]);
    expect(clock.holds[0]).toBe(HOLD['trigger-revealed']);
  });

  /**
   * Au-delà du retard toléré, le récit ne raconte plus, il traîne : on pose
   * tout d'un coup. Aucune information n'est perdue.
   */
  it('s’effondre sur l’état serveur quand le retard devient trop grand', () => {
    const clock = manualScheduler();
    const { played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule, maxLagMs: 200 });

    queue.push(payload({ type: 'card-placed', seat: 1, card: '10C' }, armedView));
    queue.push(payload({ type: 'pile-won', winner: 1, count: 6 }, emptyView));

    expect(queue.pending()).toBe(0);
    expect(queue.lagMs()).toBe(0);
    // Toutes les révélations ont été appliquées, aucune n'a été sautée — et
    // la clôture de la pose, périmée, a laissé la place à la seule qui compte.
    expect(played.map((beat) => beat.event?.type ?? 'fin')).toEqual([
      'card-placed',
      'pile-won',
      'fin',
    ]);
  });

  /**
   * Un récit effondré se montre sans sonner : sinon on entendrait la partie
   * manquée en une fraction de seconde (`lib/display.ts`).
   */
  it('marque les battements d’un effondrement comme un rattrapage', () => {
    const clock = manualScheduler();
    const flags: [string, boolean][] = [];
    const queue = createDisplayQueue(
      {
        applyTruth: () => undefined,
        playBeat: (beat: Beat, rattrapage?: boolean) => void flags.push([beat.event?.type ?? 'fin', rattrapage === true]),
        setLagging: () => undefined,
      },
      { scheduler: clock.schedule, maxLagMs: 200 },
    );

    queue.push(payload({ type: 'card-placed', seat: 1, card: '10C' }, armedView));
    expect(flags).toEqual([['card-placed', false]]);
    queue.push(payload({ type: 'pile-won', winner: 1, count: 6 }, emptyView));
    expect(flags.slice(1)).toEqual([
      ['pile-won', true],
      ['fin', true],
    ]);
  });

  /**
   * La fin de partie est la seule exception : plus rien ne se joue, donc un
   * retard ne coûte rien à personne. Sans cette exemption, le plafond
   * effondrerait le seul plein écran du jeu.
   */
  /**
   * Mesuré en jouant : un effondrement tombé sur la révélation d'un
   * déclencheur a réduit sa lecture à **12 millisecondes** — soit exactement
   * le défaut que toute cette file existe pour réparer. Le récit peut sauter
   * n'importe quoi sauf le moment où le joueur doit comprendre pourquoi il a
   * le droit de taper.
   */
  it('ne laisse jamais l’effondrement avaler le déclencheur', () => {
    const clock = manualScheduler();
    const { played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule, maxLagMs: 1 });

    queue.push(payload({ type: 'card-placed', seat: 1, card: '10C' }, armedView));
    queue.push(payload({ type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] }, armedView));

    // Le battement du déclencheur attend son tour, avec tout son temps de pose.
    const held = clock.holds.at(-1);
    expect(held).toBe(HOLD['trigger-revealed']);
    expect(played.at(-1)?.event?.type).toBe('trigger-revealed');
    expect(played.at(-1)?.patch.armed).toEqual([1, 2]);
  });

  /**
   * L'autre moitié du garde-fou : un `pile-won` arrivé trop vite ne doit pas
   * emporter une révélation qui n'a pas encore été jouée. Sans cela, le
   * déclencheur repassait sous les 300 ms mesurés à l'écran.
   */
  it('ne s’effondre pas tant qu’un déclencheur attend son tour', () => {
    const clock = manualScheduler();
    const { played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule, maxLagMs: 1 });

    queue.push(payload({ type: 'card-placed', seat: 1, card: '10C' }, armedView));
    queue.push(payload({ type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] }, armedView));
    const beforeCount = played.length;
    queue.push(payload({ type: 'pile-won', winner: 1, count: 6 }, emptyView));

    // Rien n'a été joué d'avance : la révélation garde son temps de pose.
    expect(played).toHaveLength(beforeCount);
    expect(queue.pending()).toBeGreaterThan(0);
  });

  it('laisse la fin de partie tenir l’écran malgré le plafond', () => {
    const clock = manualScheduler();
    const { sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule, maxLagMs: 500 });
    const over = viewWith({ phase: 'over', winner: 0 });

    expect(HOLD['game-over']).toBeGreaterThan(500);
    expect(QUEUE_MAX_LAG_MS).toBeGreaterThan(940);
    queue.push(payload({ type: 'game-over', winner: 0 }, over));
    // Pas d'effondrement : le battement de clôture attend son tour.
    expect(queue.pending()).toBe(1);
    expect(clock.holds[0]).toBe(HOLD['game-over']);
  });

  it('jette ce qui restait à jouer quand la liaison tombe', () => {
    const clock = manualScheduler();
    const { played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule });

    queue.push(payload({ type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] }, armedView));
    queue.clear();
    expect(queue.pending()).toBe(0);

    clock.tick();
    expect(played).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */

describe('le défi perdu, raconté dans l’ordre (audit table, § 1.2)', () => {
  const avant: readonly Card[] = ['QS', '8H', '9D'];
  const enDefi = viewWith({ pile: avant, phase: 'defi' });
  // La vue finale du pas : le tas est déjà parti chez le gagnant.
  const apres = viewWith({ pile: [], phase: 'pose' });

  function jouerLePas() {
    const clock = manualScheduler();
    const { played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule });
    queue.settle(enDefi);
    queue.push(payload({ type: 'card-placed', seat: 1, card: '7C' }, apres));
    queue.push(payload({ type: 'defi-failed', winner: 0 }, apres));
    queue.push(payload({ type: 'pile-won', winner: 0, count: 4 }, apres));
    while (clock.pending() > 0) clock.tick();
    return played;
  }

  it('pose la carte fautive sur le tas qu’on voyait, au lieu de vider le tas', () => {
    const played = jouerLePas();
    const pose = played.find((beat) => beat.event?.type === 'card-placed');
    expect(pose?.patch.pile).toEqual([...avant, '7C']);
    expect(pose?.patch.drop).toMatchObject({ seat: 1, card: '7C' });
  });

  it('ne recale jamais la scène entre la pose et le ramassage', () => {
    const played = jouerLePas();
    const types = played.map((beat) => beat.event?.type ?? 'fin');
    // Une clôture au repos (la vue de départ), puis le récit, puis UNE clôture.
    expect(types).toEqual(['fin', 'card-placed', 'defi-failed', 'pile-won', 'fin']);
  });

  it('fait partir le ramassage des cartes qui étaient à l’écran', () => {
    const played = jouerLePas();
    const vol = played.find((beat) => beat.event?.type === 'pile-won');
    expect(vol?.patch.pile).toEqual([]);
    expect(vol?.patch.capture?.cards).toEqual(['8H', '9D', '7C']);
  });
});

describe('la file sait si elle est au repos (audit table, § 1.3)', () => {
  it('ne se dit pas au repos tant qu’un battement reste à jouer', () => {
    const clock = manualScheduler();
    const { sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule });
    expect(queue.idle()).toBe(true);
    queue.push(payload({ type: 'card-placed', seat: 1, card: '10C' }, armedView));
    expect(queue.idle()).toBe(false);
    clock.tick();
    expect(queue.idle()).toBe(true);
  });

  it('remet une vérité tardive à la fin du récit, pas au milieu', () => {
    const clock = manualScheduler();
    const { played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: clock.schedule });
    queue.push(payload({ type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] }, armedView));
    queue.settle(emptyView);
    // La paire reste à l'écran : rien n'a été recalé par-dessus.
    expect(played).toHaveLength(1);
    clock.tick();
    expect(played.at(-1)?.event).toBeNull();
    expect(played.at(-1)?.patch.pile).toEqual([]);
  });

  it('recale tout de suite une vérité qui arrive au repos', () => {
    const { played, sink } = recordingSink();
    const queue = createDisplayQueue(sink, { scheduler: manualScheduler().schedule });
    queue.settle(armedView);
    expect(played).toHaveLength(1);
    expect(played[0]?.patch.pile).toEqual(PAIR);
  });
});

describe('le récit publié par le serveur (`beat`)', () => {
  const beat = (patch: Partial<NonNullable<EventPayload['beat']>>): NonNullable<EventPayload['beat']> => ({
    index: 0,
    count: 1,
    atMs: 0,
    holdMs: 160,
    pile: [],
    burnedCount: 0,
    handCounts: [3, 3, 3],
    ...patch,
  });

  it('dessine le tas, les mains et la durée du serveur, pas ceux de la vue finale', () => {
    const fin = viewWith({ pile: [], phase: 'pose' });
    const beats = expand({
      event: { type: 'card-placed', seat: 1, card: '7C' },
      view: fin,
      beat: beat({ pile: ['QS', '7C'], handCounts: [3, 2, 3] }),
    });
    expect(beats[0]?.patch.pile).toEqual(['QS', '7C']);
    expect(beats[0]?.patch.handCounts).toEqual([3, 2, 3]);
    expect(beats[0]?.hold).toBe(160);
  });

  it('tient quand même la révélation assez longtemps pour la lire', () => {
    const beats = expand({
      event: { type: 'trigger-revealed', trigger: 'paire', cards: ['10D', '10C'] },
      view: armedView,
      beat: beat({ holdMs: 70, pile: PAIR }),
    });
    expect(beats[0]?.hold).toBe(HOLD['trigger-revealed']);
  });
});

describe('le défi raconté', () => {
  it('ne s’annonce qu’au battement de sa figure, et part avec le tas', () => {
    const enDefi = viewWith({ pile: ['KS'], phase: 'defi', defiRank: 'K', defiSeat: 1, challenger: 0, defiTriesLeft: 3 });
    const pose = expand(payload({ type: 'card-placed', seat: 0, card: 'KS' }, enDefi), 1, []);
    expect(pose[0]?.patch.defi).toBeUndefined();
    const ouvre = expand(payload({ type: 'defi-started', challenger: 0, defiSeat: 1, rank: 'K', tries: 3 }, enDefi), 1, ['KS']);
    expect(ouvre[0]?.patch.defi).toEqual({ rank: 'K', seat: 1, challenger: 0, triesLeft: 3 });
    const part = expand(payload({ type: 'pile-won', winner: 0, count: 4 }, emptyView), 1, ['KS']);
    expect(part[0]?.patch.defi).toBeNull();
  });
});
