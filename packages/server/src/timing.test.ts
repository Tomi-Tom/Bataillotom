import { describe, expect, it } from 'vitest';
import { PING_INTERVAL_MS, PING_TIMEOUT_MS } from './timing.js';

describe('détection de coupure (P1-3)', () => {
  it('détecte une coupure en moins de 8 s, pas en 40 s', () => {
    // Pire cas Socket.IO : un ping manqué juste après l'envoi du précédent.
    expect(PING_INTERVAL_MS + PING_TIMEOUT_MS).toBeLessThan(8_000);
  });

  it('ne descend pas sous 3 s : un blip réseau ordinaire ne doit pas mentir non plus', () => {
    expect(PING_INTERVAL_MS + PING_TIMEOUT_MS).toBeGreaterThan(3_000);
  });
});
