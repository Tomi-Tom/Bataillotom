/**
 * Le magasin, sur le seul point qui a changé de source de vérité.
 *
 * Nommer un siège se déduisait autrefois de ce que l'onglet savait : mon nom,
 * et les robots que j'avais ouverts moi-même. Un joueur arrivé par le lien
 * d'invitation restait « Joueur 3 » pour tout le monde. Le serveur publie
 * désormais l'occupation, pseudo compris.
 */

import { describe, expect, it } from 'vitest';

import { nameOfSeat, useStore, type StoreState } from './store.js';

function seatInfo(seat: number, over: Partial<{ name: string; isBot: boolean }> = {}) {
  return {
    seat,
    name: '',
    occupied: true,
    ready: false,
    connected: true,
    isBot: false,
    standIn: false,
    disconnectedUntil: null,
    ...over,
  };
}

function stateWith(seats: ReturnType<typeof seatInfo>[], mine: number, myName = ''): StoreState {
  return { ...useStore.getState(), seats, seat: mine, myName };
}

describe('nameOfSeat', () => {
  it('rend le pseudo publié par le serveur', () => {
    const state = stateWith([seatInfo(0, { name: 'Tom' }), seatInfo(1, { name: 'Léa' })], 0);
    expect(nameOfSeat(state, 1)).toBe('Léa');
  });

  it('me nomme moi-même, sans dépendre du serveur', () => {
    const state = stateWith([seatInfo(0, { name: 'Tom' })], 0, 'Tom');
    expect(nameOfSeat(state, 0)).toBe('Tom');
  });

  it('dit « Vous » quand je n’ai pas donné de nom', () => {
    expect(nameOfSeat(stateWith([seatInfo(0)], 0), 0)).toBe('Vous');
  });

  it('nomme un robot anonyme par son siège', () => {
    const state = stateWith([seatInfo(0), seatInfo(1, { isBot: true })], 0);
    expect(nameOfSeat(state, 1)).toBe('Robot 2');
  });

  it('retombe sur le numéro pour un siège que le serveur n’a pas encore décrit', () => {
    expect(nameOfSeat(stateWith([seatInfo(0)], 0), 4)).toBe('Joueur 5');
  });
});
