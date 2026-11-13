/**
 * Les deux règles que Tom tranchera (audit des règles, n° 4 et n° 5), chacune
 * réglable par une option de table. Les défauts gardent le comportement
 * historique tant qu'il n'a pas répondu.
 */
import { describe, it, expect } from 'vitest';
import { applyAction, DEFAULT_OPTIONS, sanitizeOptions } from './game.js';
import { createSeededRng } from './rng.js';
import type { GameState, RoomOptions } from './types.js';
import type { Card } from './deck.js';

const rng = createSeededRng(3);

function table(hands: Card[][], options: Partial<RoomOptions> = {}, over: Partial<GameState> = {}): GameState {
  const n = hands.length;
  return {
    options: { ...DEFAULT_OPTIONS, ...options },
    playerCount: n,
    turn: 0,
    direction: 1,
    hands,
    pile: [],
    burned: [],
    phase: 'pose',
    challenger: null,
    defiSeat: null,
    defiTriesLeft: 0,
    defiRank: null,
    slapWinner: null,
    retard: new Array(n).fill(0),
    eliminated: new Array(n).fill(false),
    winner: null,
    seed: '',
    actionCount: 0,
    ...over,
  };
}

describe('les défauts ne changent pas', () => {
  it('claqueEnDefi et suivantApresFenetre sont activées par défaut (Tom, 13 nov.)', () => {
    expect(DEFAULT_OPTIONS.claqueEnDefi).toBe(true);
    expect(DEFAULT_OPTIONS.suivantApresFenetre).toBe(true);
    expect(sanitizeOptions({}).claqueEnDefi).toBe(true);
    expect(sanitizeOptions({ claqueEnDefi: false }).claqueEnDefi).toBe(false);
  });
});

describe('R18 — claquer pendant un défi (option « claqueEnDefi »)', () => {
  it('désactivée : taper pendant un défi brûle une carte', () => {
    let st = table([['8D', 'KS'], ['9C', '7C'], ['10D', '9D']]);
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    const tap = applyAction(st, { type: 'slap' }, rng, 2);
    expect(tap.events.map((e) => e.type)).toEqual(['false-slap']);
    expect(tap.state.burned).toEqual(['9D']);
  });

  it('désactivée : une paire de 7 en plein défi reste masquée', () => {
    let st = table([['8D', 'KS'], ['9C', '7C'], ['10D', '9D']], { claqueEnDefi: false });
    st = applyAction(st, { type: 'pose' }, rng, 0).state; // KS
    st = { ...st, pile: [...st.pile, '7H'] };
    st = { ...st, hands: [st.hands[0]!, ['9C', '7C'], st.hands[2]!] };
    const step = applyAction(st, { type: 'pose' }, rng, 1); // 7C sur 7H
    expect(step.state.phase).toBe('defi');
    expect(step.events.some((e) => e.type === 'trigger-revealed')).toBe(false);
  });

  it('activée : la paire ouvre la fenêtre sans effacer le défi', () => {
    let st = table([['8D', 'KS'], ['9C', '7C'], ['10D', '9D']], { claqueEnDefi: true });
    st = applyAction(st, { type: 'pose' }, rng, 0).state; // KS
    st = { ...st, pile: [...st.pile, '7H'] };
    const step = applyAction(st, { type: 'pose' }, rng, 1); // 7C sur 7H : paire
    expect(step.state.phase).toBe('tap-window');
    expect(step.events.find((e) => e.type === 'trigger-revealed')).toMatchObject({ trigger: 'paire' });
    expect(step.state.challenger).toBe(0);
    expect(step.state.defiTriesLeft).toBe(2);
  });

  it('activée : la claque gagne le tas et annule le défi', () => {
    let st = table([['8D', 'KS'], ['9C', '7C'], ['10D', '9D']], { claqueEnDefi: true });
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    st = { ...st, pile: [...st.pile, '7H'] };
    st = applyAction(st, { type: 'pose' }, rng, 1).state;
    const step = applyAction(st, { type: 'slap' }, rng, 2);
    expect(step.state.slapWinner).toBe(2);
    expect(step.state.challenger).toBeNull();
    expect(step.state.phase).toBe('pose');
    expect(step.state.turn).toBe(2);
    expect(step.state.hands[2]).toHaveLength(5);
  });

  it('activée : à l’expiration, le défi reprend là où il en était', () => {
    let st = table([['8D', 'KS'], ['9C', '7C'], ['10D', '9D']], { claqueEnDefi: true });
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    st = { ...st, pile: [...st.pile, '7H'] };
    st = applyAction(st, { type: 'pose' }, rng, 1).state;
    const step = applyAction(st, { type: 'tap-window-expired' }, rng);
    expect(step.state.phase).toBe('defi');
    expect(step.state.turn).toBe(1);
    expect(step.state.defiSeat).toBe(1);
    expect(step.state.defiTriesLeft).toBe(2);
    expect(step.events.some((e) => e.type === 'card-placed')).toBe(false);
  });

  it('activée : si le dernier essai forme la paire, le challenger ramasse à l’expiration', () => {
    let st = table([['8D', 'JS'], ['9C', '7C'], ['10D', '9D']], { claqueEnDefi: true });
    st = applyAction(st, { type: 'pose' }, rng, 0).state; // Valet : un essai
    st = { ...st, pile: [...st.pile, '7H'] };
    st = applyAction(st, { type: 'pose' }, rng, 1).state; // 7C sur 7H
    expect(st.phase).toBe('tap-window');
    const step = applyAction(st, { type: 'tap-window-expired' }, rng);
    expect(step.events.map((e) => e.type)).toContain('defi-failed');
    expect(step.state.turn).toBe(0);
    expect(step.state.pile).toEqual([]);
  });

  it('activée : une paire de Rois se tape, et le défi relayé reprend si personne ne tape', () => {
    let st = table([['8D', 'KS'], ['9C', 'KH'], ['10D', '9D']], { claqueEnDefi: true });
    st = applyAction(st, { type: 'pose' }, rng, 0).state; // KS
    const step = applyAction(st, { type: 'pose' }, rng, 1); // KH : relais + paire
    const types = step.events.map((e) => e.type);
    expect(types).toContain('defi-relayed');
    expect(types).toContain('trigger-revealed');
    expect(step.state.phase).toBe('tap-window');
    const after = applyAction(step.state, { type: 'tap-window-expired' }, rng);
    expect(after.state.phase).toBe('defi');
    expect(after.state.challenger).toBe(1);
    expect(after.state.turn).toBe(2);
  });

  it('activée : le Mariage existe enfin quand les figures paient', () => {
    let st = table([['8D', 'KS'], ['9C', 'QH'], ['10D', '9D']], { claqueEnDefi: true, mariage: true });
    st = applyAction(st, { type: 'pose' }, rng, 0).state;
    const step = applyAction(st, { type: 'pose' }, rng, 1);
    expect(step.events.find((e) => e.type === 'trigger-revealed')).toMatchObject({ trigger: 'mariage' });
  });

  it('activée : un défi lancé sur une paire ouvre la fenêtre, puis le défi court', () => {
    let st = table([['8D', 'KS'], ['9C', '7C'], ['10D', '9D']], { claqueEnDefi: true }, { pile: ['KH'] });
    const step = applyAction(st, { type: 'pose' }, rng, 0);
    expect(step.state.phase).toBe('tap-window');
    st = applyAction(step.state, { type: 'tap-window-expired' }, rng).state;
    expect(st.phase).toBe('defi');
    expect(st.turn).toBe(1);
  });
});

describe('R22 — qui rejoue après une fenêtre expirée (option « suivantApresFenetre »)', () => {
  function windowOpenBy0(options: Partial<RoomOptions>): GameState {
    let st = table([['8D', '9S'], ['8C', '10C'], ['JD', '8H']], options, { pile: ['9H', '7D'] });
    st = applyAction(st, { type: 'pose' }, rng, 0).state; // sandwich 9-7-9
    expect(st.phase).toBe('tap-window');
    return st;
  }

  it('désactivée : le même joueur rejoue, d’office', () => {
    const step = applyAction(windowOpenBy0({ suivantApresFenetre: false }), { type: 'tap-window-expired' }, rng);
    expect(step.events[0]).toMatchObject({ type: 'card-placed', seat: 0, card: '8D' });
  });

  it('activée : le joueur suivant prend la main, sans pose d’office', () => {
    const step = applyAction(windowOpenBy0({ suivantApresFenetre: true }), { type: 'tap-window-expired' }, rng);
    expect(step.events.some((e) => e.type === 'card-placed')).toBe(false);
    expect(step.events).toContainEqual({ type: 'turn-passed', seat: 1 });
    expect(step.state.phase).toBe('pose');
    expect(step.state.turn).toBe(1);
    expect(step.state.pile).toHaveLength(3);
  });
});

