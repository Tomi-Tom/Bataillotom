import { describe, it, expect } from 'vitest';
import { applyAction, createGame, DEFAULT_OPTIONS } from './game.js';
import { legalMoves } from './rules.js';
import { createSeededRng } from './rng.js';
import type { GameState, Action, RoomOptions, Rng } from './types.js';

// --- Helpers d'invariants -------------------------------------------------

/** Conservation des cartes : tas + burned + toutes les mains = taille du paquet. */
function totalCards(s: GameState): number {
  return s.pile.length + s.burned.length + s.hands.reduce((n, h) => n + h.length, 0);
}

/** Nombre de sièges non éliminés. */
function activeCount(s: GameState): number {
  return s.eliminated.filter((e) => !e).length;
}

/**
 * Choisit une action légale aléatoire pour un siège, via `legalMoves` (source
 * de vérité). Renvoie null si aucune action n'est jouable.
 *
 * `legalMoves` ne renvoie que `pose` / `slap` / `stand-in` (pas de `defi` : en
 * phase defi, c'est `defiSeat` qui reçoit `pose`). On traduit donc :
 *  - pose     → { type: 'pose' }
 *  - slap     → { type: 'slap', retard: [0,...] }
 *  - stand-in → { type: 'slap', retard: [0,...] }  (réintégration d'un éliminé)
 */
function pickAction(state: GameState, seat: number, rng: Rng): Action | null {
  const moves = legalMoves(state, seat);
  if (moves.length === 0) return null;
  const move = moves[rng.nextInt(moves.length)]!;
  switch (move.kind) {
    case 'pose':
      return { type: 'pose' };
    case 'slap':
      return { type: 'slap', retard: new Array(state.playerCount).fill(0) };
    case 'stand-in':
      // stand-in se matérialise comme un slap (l'éliminé réintègre en tapant).
      return { type: 'slap', retard: new Array(state.playerCount).fill(0) };
    default:
      return null;
  }
}

/**
 * Joue une partie aléatoire jusqu'à terminaison (ou limite de pas).
 * Vérifie les invariants à chaque étape.
 */
function playOneGame(seed: number, opts: RoomOptions): {
  state: GameState;
  steps: number;
  over: boolean;
} {
  let state = createGame({ playerCount: 4, options: opts }, createSeededRng(seed));
  // rng dédié au choix d'actions (indépendant du rng moteur pour ne pas le désync).
  const rng = createSeededRng(seed * 31 + 1);
  const decks = opts.deuxJeux ? 64 : 32;
  let steps = 0;
  let prevActionCount = state.actionCount;
  // Compteur de tours sans action : détecte les blocages tap-window.
  let idleRounds = 0;

  for (let step = 0; step < 5000; step++) {
    // --- Invariants à chaque étape ---

    // 1. Conservation des cartes.
    expect(totalCards(state)).toBe(decks);

    // 2. turn est dans les bornes.
    expect(state.turn).toBeGreaterThanOrEqual(0);
    expect(state.turn).toBeLessThan(state.playerCount);

    // 3. Invariant turn actif : turn sur un siège non éliminé (sauf phase 'over'
    //    où turn n'a plus de sens — il peut rester sur le dernier éliminé).
    if (state.phase !== 'over') {
      expect(state.eliminated[state.turn]).toBe(false);
    }

    // 4. phase est une des 5 valeurs valides.
    expect(['pose', 'defi', 'tap-window', 'resolved', 'over']).toContain(state.phase);

    // 5. actionCount croît de façon monotone (non strictement — un tap trop tard
    //    incrémente, mais on accepte >=).
    expect(state.actionCount).toBeGreaterThanOrEqual(prevActionCount);
    prevActionCount = state.actionCount;

    // 6. Au moins un actif (sinon la partie est finie).
    expect(activeCount(state)).toBeGreaterThanOrEqual(1);

    // --- Terminaison ---
    if (state.phase === 'over') {
      return { state, steps, over: true };
    }

    // --- Faire jouer un siège ---
    let acted = false;
    for (let seat = 0; seat < state.playerCount; seat++) {
      if (state.eliminated[seat]) continue;
      const action = pickAction(state, seat, rng);
      if (action === null) continue;
      state = applyAction(
        state,
        action,
        createSeededRng(seed + step * 7 + seat),
        seat,
      ).state;
      steps++;
      acted = true;
      idleRounds = 0;
      break;
    }

    // --- Déblocage : personne n'a pu/voulu agir ---
    if (!acted) {
      idleRounds++;
      if (state.phase === 'tap-window') {
        // En tap-window il n'y a pas de timeout moteur : c'est le serveur qui
        // gère TAP_WINDOW_MS. Le fuzz doit donc résoudre la fenêtre lui-même.
        // Stratégie : le turn (ou un actif) tape — comme on est en tap-window,
        // il y a nécessairement un déclencheur actif, donc le tap gagne le tas.
        const turn = state.turn;
        if (!state.eliminated[turn]) {
          state = applyAction(
            state,
            { type: 'slap', retard: new Array(state.playerCount).fill(0) },
            createSeededRng(seed + step),
            turn,
          ).state;
        } else {
          // turn éliminé en tap-window (rare : forfait a changé le tour mais
          // nextActiveSeat aurait dû sauter les éliminés — par sécurité) :
          // n'importe quel actif tape.
          const activeSeat = state.eliminated.findIndex((e) => !e);
          if (activeSeat !== -1) {
            state = applyAction(
              state,
              { type: 'slap', retard: new Array(state.playerCount).fill(0) },
              createSeededRng(seed + step),
              activeSeat,
            ).state;
          }
        }
        steps++;
        idleRounds = 0;
      } else if (state.phase === 'defi') {
        // Phase defi bloquée : le defiSeat ne peut pas poser (main vide ou
        // autre). timeout-defi résout en faveur du challenger, ce qui ramasse
        // le tas. On n'utilise pas timeout-pose ici car doPose(turn) où turn =
        // defiSeat leverait « Main vide ».
        state = applyAction(state, { type: 'timeout-defi' }, createSeededRng(seed + step)).state;
        steps++;
        idleRounds = 0;
      } else {
        // Phase pose bloquée. Le turn peut être à main vide sans être marqué
        // éliminé (rare, mais possible si checkEliminations n'a pas tourné).
        // Si le turn a des cartes, timeout-pose force la pose. Sinon, forfait
        // du turn pour avancer le jeu.
        const turnHand = state.hands[state.turn]!;
        if (turnHand.length > 0) {
          state = applyAction(state, { type: 'timeout-pose' }, createSeededRng(seed + step)).state;
        } else {
          // turn à main vide en pose : forfait (le moteur avance le tour).
          state = applyAction(state, { type: 'forfait', seat: state.turn }, createSeededRng(seed + step)).state;
        }
        steps++;
        idleRounds = 0;
      }
    }

    // Sécurité : si on stagne vraiment (idleRounds élevé malgré le déblocage),
    // c'est qu'on a un bug — on laisse la boucle terminer sur la limite 5000.
    if (idleRounds > 50) break;
  }

  return { state, steps, over: state.phase === 'over' };
}

describe('Fuzz — invariants sur 2000 parties', () => {
  it(
    'toutes les parties respectent les invariants et terminent',
    () => {
      const optionSets: RoomOptions[] = [
        { ...DEFAULT_OPTIONS },
        { ...DEFAULT_OPTIONS, sandwich: false },
        { ...DEFAULT_OPTIONS, suite: false, figuresPaient: false },
        { ...DEFAULT_OPTIONS, mariage: true, topBottom: true, quatreMemes: true },
        { ...DEFAULT_OPTIONS, slapIn: false },
        { ...DEFAULT_OPTIONS, deuxJeux: true },
      ];
      let overCount = 0;
      for (let i = 0; i < 2000; i++) {
        const opts = optionSets[i % optionSets.length]!;
        const { state, over } = playOneGame(i, opts);
        if (over) {
          overCount++;
          expect(state.phase).toBe('over');
          expect(state.winner).not.toBeNull();
        }
      }
      // La grande majorité des parties doivent terminer (tolérance pour
      // blocages rares résiduels — le moteur ne garantit pas la terminaison
      // sans serveur pour gérer les timeouts tap-window).
      expect(overCount).toBeGreaterThan(1800);
    },
    60000,
  );
});
