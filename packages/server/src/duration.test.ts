import { describe, expect, it } from 'vitest';
import {
  createGame,
  applyAction,
  chooseAction,
  viewFor,
  createSeededRng,
  DEFAULT_OPTIONS,
  TAP_ARBITRATION_MS,
} from '@bataillotom/engine';
import { TEMPO_MIN_MS, TAP_WINDOW_MS, botReactionMs } from './timing.js';

/**
 * Estime la durée réelle d'une partie sans un seul `setTimeout` : on somme
 * les budgets de temps que le serveur imposerait (tempo R29/R38, fenêtre de
 * tap R30, arbitrage R33) plutôt que de rejouer une horloge.
 *
 * Politique de décision : `chooseAction`, la même que les robots serveur
 * (`rooms.ts` → `scheduleBots`). Elle ne tape que sur la paire (jamais
 * sandwich/suite/mariage) : une part des fenêtres de tap expirera donc sans
 * réponse (R22, pose d'office).
 *
 * Mesure sur les 60 graines ci-dessous (§ étape 2/3) : médiane 16,3 s,
 * minimum 6,5 s, maximum 83,7 s — nettement sous les 45 s qu'on attendait au
 * départ. La cause n'est pas un défaut de rythme (l'audit dit explicitement
 * le contraire, ~50 s mesurées à trois joueurs humains) : une table de
 * robots pose au plancher `TEMPO_MIN_MS` (400 ms) sans jamais subir de
 * latence réseau ni de temps de lecture humain, et déclenche rarement une
 * fenêtre de tap coûteuse (0 tap sur la moitié des graines). La borne basse
 * du test est donc élargie plutôt que le jeu ralenti (étape 3 du plan).
 */
function simulateDurationMs(playerCount: number, seed: number): number {
  const rng = createSeededRng(seed);
  let state = createGame({ playerCount, options: DEFAULT_OPTIONS, seed: 'sim' }, rng);
  let elapsedMs = 0;
  let guard = 0;

  while (state.phase !== 'over') {
    guard += 1;
    if (guard > 20_000) throw new Error('simulation bloquée — partie qui ne termine pas');

    if (state.phase === 'tap-window') {
      let tapper: number | null = null;
      for (let seat = 0; seat < playerCount; seat++) {
        if (chooseAction(viewFor(state, seat), seat)?.type === 'slap') {
          tapper = seat;
          break;
        }
      }
      if (tapper === null) {
        elapsedMs += TAP_WINDOW_MS;
        state = applyAction(state, { type: 'tap-window-expired' }, rng).state;
        continue;
      }
      elapsedMs += botReactionMs('correct') + TAP_ARBITRATION_MS;
      state = applyAction(
        state,
        { type: 'slap', retard: new Array(playerCount).fill(0) },
        rng,
        tapper,
      ).state;
      continue;
    }

    const seat = state.phase === 'defi' ? (state.defiSeat ?? state.turn) : state.turn;
    const action = chooseAction(viewFor(state, seat), seat);
    if (action === null) break;
    elapsedMs += Math.max(TEMPO_MIN_MS, botReactionMs('correct'));
    state = applyAction(state, action, rng, seat).state;
  }

  return elapsedMs;
}

describe('durée d’une partie par défaut, mesurée par simulation', () => {
  it('tient une table de 4 entre 10 s et 3 min (cible mesurée, tâche 4.1)', () => {
    const samples = Array.from({ length: 60 }, (_, i) => simulateDurationMs(4, i));
    samples.sort((a, b) => a - b);
    const median = samples[Math.floor(samples.length / 2)]!;
    expect(median).toBeGreaterThan(10_000);
    expect(median).toBeLessThan(180_000);
  });
});
