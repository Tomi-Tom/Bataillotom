/**
 * Le son de la main part avec la main.
 *
 * `slap()` envoie d'abord le paquet (l'invariant de `queue.ts`), puis peint
 * l'onde et joue le geste — dans le même gestionnaire, sans rien attendre :
 * ni accusé, ni rendu, ni file d'affichage. Le verdict, lui, sonne à
 * l'accusé : gagné, la claque ; brûlé, la fausse claque.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ordre: string[] = [];
let accuse: ((ack: unknown, rttMs: number) => void) | null = null;

vi.mock('./socket.js', () => ({
  request: vi.fn(),
  send: vi.fn(),
  emitSlap: vi.fn((_payload: unknown, rappel: (ack: unknown, rttMs: number) => void) => {
    ordre.push('paquet');
    accuse = rappel;
  }),
}));
vi.mock('./pressFeedback.js', () => ({ pressFeedback: vi.fn(() => ordre.push('onde')) }));
vi.mock('../audio/bruitages.js', () => ({ geste: vi.fn(() => ordre.push('geste')) }));
vi.mock('../audio/declencheurs.js', () => ({
  sonDeMonVerdict: vi.fn((issue: string) => ordre.push(`verdict:${issue}`)),
}));
vi.mock('../anim/haptics.js', () => ({ haptic: vi.fn() }));
vi.mock('./serverClock.js', () => ({ serverNow: () => 1000 }));
vi.mock('./display.js', () => ({ display: { settle: vi.fn(), clear: vi.fn() } }));
vi.mock('./router.js', () => ({ goToTable: vi.fn(), goHome: vi.fn() }));
vi.mock('./identity.js', () => ({ recordReaction: vi.fn() }));

const etat = {
  seat: 0,
  triggerSeenAt: null,
  deadline: null,
  stage: { pile: ['7S', '7H'] },
  view: {
    phase: 'tap-window',
    pile: ['7S', '7H'],
    options: { figuresPaient: true, sandwich: false, suite: false, mariage: false, topBottom: false, quatreMemes: false, slapIn: false, deuxJeux: false, claqueEnDefi: false, suivantApresFenetre: false },
  },
  recordRtt: vi.fn(),
  showVerdict: vi.fn(),
};
vi.mock('./store.js', () => ({ useStore: { getState: () => etat } }));

import { slap } from './actions.js';

beforeEach(() => {
  ordre.length = 0;
  accuse = null;
});

describe('le son de la claque', () => {
  it('part dans le gestionnaire, juste après le paquet et l’onde', () => {
    slap();
    expect(ordre).toEqual(['paquet', 'onde', 'geste']);
  });

  it('le verdict sonne à l’accusé du serveur', () => {
    slap();
    accuse!({ ok: true, outcome: 'gagne', reactionMs: 210 }, 40);
    expect(ordre.at(-1)).toBe('verdict:gagne');
  });
});
