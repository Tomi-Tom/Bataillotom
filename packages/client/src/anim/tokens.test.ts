import { describe, expect, it } from 'vitest';

import {
  CARD_TRAVEL_MS,
  HOLD,
  HOLD_CEILING_MS,
  QUEUE_MAX_LAG_MS,
  REDUCED_TEMPO,
  SEATS,
  TRIGGER_COPY,
  seatOf,
} from './tokens.js';

/**
 * Le budget de temps est un contrat, pas une préférence.
 *
 * Une bataille corse à 32 cartes, c'est 150 à 400 poses par partie : chaque
 * milliseconde inscrite dans `HOLD` est multipliée par autant. Ces tests sont
 * le seul endroit qui empêche ce budget de glisser en douce.
 */
describe('le budget de temps', () => {
  it('tient le plafond de 320 ms, sauf pour la fin de partie', () => {
    for (const [type, hold] of Object.entries(HOLD)) {
      if (type === 'game-over') continue;
      expect(hold, `${type} dépasse le plafond`).toBeLessThanOrEqual(HOLD_CEILING_MS);
    }
  });

  it('garde la carte posée sous 110 ms', () => {
    expect(HOLD['card-placed']).toBeLessThanOrEqual(110);
    expect(HOLD['card-placed']).toBeGreaterThanOrEqual(CARD_TRAVEL_MS);
  });

  /** Le déclencheur est le battement qui répare la fenêtre de 21 ms mesurée. */
  it('donne au déclencheur le maximum autorisé', () => {
    expect(HOLD['trigger-revealed']).toBe(HOLD_CEILING_MS);
    expect(HOLD['trigger-revealed']).toBeGreaterThan(HOLD['card-placed']);
  });

  it('laisse le passage de main au plancher', () => {
    expect(HOLD['turn-passed']).toBe(0);
  });

  it('ne laisse aucune durée négative', () => {
    for (const [type, hold] of Object.entries(HOLD)) {
      expect(hold, type).toBeGreaterThanOrEqual(0);
    }
  });

  /**
   * Le récit d'un tas raflé — verdict puis vol — doit tenir sous le retard
   * toléré, sinon la file s'effondrerait à chaque tas et l'animation la plus
   * importante du jeu ne serait jamais jouée.
   */
  it('laisse un tas raflé se raconter sans déclencher l’effondrement', () => {
    expect(HOLD['slap-resolved'] + HOLD['pile-won']).toBeLessThanOrEqual(QUEUE_MAX_LAG_MS);
  });

  it('comprime sans annuler', () => {
    expect(REDUCED_TEMPO).toBeGreaterThan(0);
    expect(REDUCED_TEMPO).toBeLessThan(1);
  });
});

describe('les huit sièges', () => {
  it('en compte huit, autant que la table', () => {
    expect(SEATS).toHaveLength(8);
  });

  /**
   * Rouge et vert sur un feutre vert est le pire couple possible pour une
   * deutéranopie, dans le jeu où la couleur porte toute l'information. Chaque
   * siège porte donc deux clés non chromatiques en plus de sa teinte.
   */
  it('donne à chacun une initiale et un motif uniques', () => {
    expect(new Set(SEATS.map((seat) => seat.mark)).size).toBe(SEATS.length);
    expect(new Set(SEATS.map((seat) => seat.motif)).size).toBe(SEATS.length);
    expect(new Set(SEATS.map((seat) => seat.color)).size).toBe(SEATS.length);
  });

  it('rend un siège plutôt que de casser le rendu sur un index aberrant', () => {
    expect(seatOf(99).seat).toBe(0);
    expect(seatOf(-1).seat).toBe(0);
  });
});

describe('les déclencheurs', () => {
  it('nomme les six déclencheurs du moteur et dit combien de cartes ils éclairent', () => {
    const kinds = Object.keys(TRIGGER_COPY);
    expect(kinds).toHaveLength(6);
    for (const kind of kinds) {
      const copy = TRIGGER_COPY[kind as keyof typeof TRIGGER_COPY];
      expect(copy.label.length, kind).toBeGreaterThan(0);
      expect(copy.cards, kind).toBeGreaterThanOrEqual(2);
    }
  });
});
