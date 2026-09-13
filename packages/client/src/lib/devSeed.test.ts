/**
 * Le crochet de graine.
 *
 * Le salon exige deux joueurs prêts pour démarrer : aucun script d'audit — ni
 * un automate qui ne sait que cliquer, ni une capture à froid — ne peut
 * atteindre l'écran de table tout seul. Ce crochet pose une vue de fixture
 * directement dans le magasin, et il n'existe qu'en développement.
 */
import { describe, expect, it } from 'vitest';

import { seedFromQuery } from './devSeed.js';
import { useStore } from './store.js';

describe('le crochet de graine (dev seulement, pour l’audit visuel)', () => {
  it('pousse une vue de table à partir de ?audit-table=1', () => {
    useStore.getState().reset();
    seedFromQuery('?audit-table=1');
    expect(useStore.getState().seat).toBe(0);
    expect(useStore.getState().view?.phase).toBe('tap-window');
  });

  it('ne fait rien sans le paramètre', () => {
    useStore.getState().reset();
    seedFromQuery('?rien=1');
    expect(useStore.getState().seat).toBeNull();
  });
});
