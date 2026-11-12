/**
 * Fuzz sans tolérance : des milliers de parties à 2, 4 et 8 joueurs, toutes
 * options tirées au sort, avec faux taps, slap-in, expirations de fenêtre et
 * poses d'office. Aucune partie ne doit se figer ni tourner sans fin.
 *
 * L'ancien fuzz ne jouait qu'à 4, ne faisait jamais de faux tap, débloquait
 * lui-même les défis coincés et tolérait 10 % de parties non finies : il
 * passait à côté des trois blocages de l'audit du 12 nov.
 */
import { describe, it, expect } from 'vitest';
import { applyAction, createGame, OPTION_IDS } from './game.js';
import { legalMoves } from './rules.js';
import { narrate } from './pacing.js';
import { createSeededRng } from './rng.js';
import type { Action, GameState, RoomOptions, Rng } from './types.js';

/** Plafond d'actions : une partie qui l'atteint est comptée comme infinie. */
const MAX_ACTIONS = 200_000;

function randomOptions(rng: Rng): RoomOptions {
  const options = {} as Record<keyof RoomOptions, boolean>;
  for (const id of OPTION_IDS) options[id] = rng.nextInt(2) === 1;
  return options;
}

function fail(state: GameState, message: string): never {
  throw new Error(
    `${message} — phase ${state.phase}, tour ${state.turn}, mains ${JSON.stringify(state.hands.map((h) => h.length))}, ` +
      `éliminés ${JSON.stringify(state.eliminated)}, défi ${String(state.challenger)}→${String(state.defiSeat)}`,
  );
}

/** Les invariants vérifiés après chaque action. */
function check(state: GameState, total: number): void {
  const count = state.pile.length + state.burned.length + state.hands.reduce((n, h) => n + h.length, 0);
  if (count !== total) fail(state, `conservation : ${count} cartes au lieu de ${total}`);
  if (state.phase === 'over') {
    if (state.winner === null) fail(state, 'partie finie sans vainqueur');
    return;
  }
  const holders = state.hands.filter((h) => h.length > 0).length;
  if (holders < 2 && state.phase !== 'tap-window' && state.phase !== 'defi') fail(state, 'un seul joueur a des cartes mais la partie continue');
  if (state.phase === 'pose') {
    if (state.hands[state.turn]!.length === 0) fail(state, 'le tour est sur une main vide');
    // Hors fenêtre et hors défi : éliminé ⇔ main vide.
    for (let i = 0; i < state.playerCount; i++) {
      if ((state.eliminated[i] ?? false) !== (state.hands[i]!.length === 0)) fail(state, `siège ${i} : marque d'élimination incohérente`);
    }
  }
  if (state.phase === 'defi') {
    if (state.turn !== state.defiSeat) fail(state, 'en défi, le tour n’est pas au répondant');
    if (state.hands[state.turn]!.length === 0) fail(state, 'le répondant du défi n’a pas de carte');
    if (state.challenger === null) fail(state, 'défi sans challenger');
  }
  if (state.phase === 'tap-window' && state.pile.length < 2) fail(state, 'fenêtre ouverte sur moins de deux cartes');
}

/**
 * Un pas de « serveur » : ce que la table peut produire à cet instant, tiré au
 * sort. Les minuteries (expiration, poses d'office, fin de défi) sont des
 * actions comme les autres.
 */
function nextAction(state: GameState, rng: Rng): { action: Action; actor?: number } {
  const n = state.playerCount;
  const roll = rng.nextInt(1000);
  if (state.phase === 'tap-window') {
    if (roll < 450) return { action: { type: 'tap-window-expired' } };
    // Un tappeur au hasard, parmi ceux qui en ont le droit.
    const candidates: number[] = [];
    for (let s = 0; s < n; s++) if (legalMoves(state, s).length > 0) candidates.push(s);
    if (candidates.length === 0) return { action: { type: 'tap-window-expired' } };
    return { action: { type: 'slap' }, actor: candidates[rng.nextInt(candidates.length)]! };
  }
  // Faux tap d'un siège qui a des cartes (≈ 2 %).
  if (roll < 20) {
    const seats = [...Array(n).keys()].filter((s) => state.hands[s]!.length > 0);
    if (seats.length > 0) return { action: { type: 'slap' }, actor: seats[rng.nextInt(seats.length)]! };
  }
  // Minuteries (≈ 1 %).
  if (roll < 30) {
    return { action: state.phase === 'defi' && rng.nextInt(2) === 0 ? { type: 'timeout-defi' } : { type: 'timeout-pose' } };
  }
  return { action: { type: 'pose' }, actor: state.turn };
}

function play(players: number, seed: number): { finished: boolean; actions: number; state: GameState } {
  const pick = createSeededRng(seed * 7919 + players);
  const options = randomOptions(pick);
  let state = createGame({ playerCount: players, options }, createSeededRng(seed));
  const total = options.deuxJeux ? 64 : 32;
  const engineRng = createSeededRng(seed + 1);
  for (let i = 0; i < MAX_ACTIONS; i++) {
    check(state, total);
    if (state.phase === 'over') return { finished: true, actions: i, state };
    const { action, actor } = nextAction(state, pick);
    const before = state;
    const step = applyAction(state, action, engineRng, actor);
    state = step.state;
    // Le récit découpé retombe exactement sur l'état final : chaque temps
    // montre donc le vrai tas à son moment.
    const beats = narrate(before, step.events);
    const last = beats[beats.length - 1];
    if (last) {
      const handCounts = state.hands.map((h) => h.length);
      if (JSON.stringify(last.pile) !== JSON.stringify(state.pile) || last.burnedCount !== state.burned.length || JSON.stringify(last.handCounts) !== JSON.stringify(handCounts)) {
        fail(state, `récit faux après ${action.type} : ${JSON.stringify(step.events.map((e) => e.type))}`);
      }
    }
  }
  return { finished: false, actions: MAX_ACTIONS, state };
}

describe('Fuzz sans tolérance — aucune partie figée, aucune partie infinie', () => {
  for (const players of [2, 4, 8]) {
    it(`${String(players)} joueurs, 3000 parties, toutes options`, () => {
      const lengths: number[] = [];
      for (let seed = 1; seed <= 3000; seed++) {
        const result = play(players, seed);
        if (!result.finished) fail(result.state, `partie ${String(seed)} non finie après ${String(MAX_ACTIONS)} actions`);
        lengths.push(result.actions);
      }
      expect(lengths).toHaveLength(3000);
    }, 120_000);
  }
});
