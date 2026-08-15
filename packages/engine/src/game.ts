import type { RoomOptions, GameState, Action, GameStep, GameEvent, Rng } from './types.js';
import { IllegalActionError } from './types.js';
import { createDeck, shuffleDeck, type Card, type Rank } from './deck.js';
import { detectTriggers } from './triggers.js';
import { isFigure, triesFor, rankOf } from './deck.js';

export const DEFAULT_OPTIONS: RoomOptions = {
  figuresPaient: true,
  sandwich: true,
  suite: true,
  mariage: false,
  topBottom: false,
  quatreMemes: false,
  slapIn: true,
  deuxJeux: false,
};

export const OPTION_IDS: readonly (keyof RoomOptions)[] = [
  'figuresPaient',
  'sandwich',
  'suite',
  'mariage',
  'topBottom',
  'quatreMemes',
  'slapIn',
  'deuxJeux',
];

/** Normalise les options reçues du client : le serveur ne fait jamais confiance. */
export function sanitizeOptions(raw: unknown): RoomOptions {
  // On n'accepte que des enregistrements (objets non-tableaux). null, undefined,
  // tableaux, primitives → objet vide → on applique les défauts (pas d'erreur),
  // sauf si une clé fournie n'est pas un booléen (ça, c'est une erreur).
  const isRecord =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw);
  const source: Record<string, unknown> = isRecord
    ? (raw as Record<string, unknown>)
    : {};
  const options: RoomOptions = { ...DEFAULT_OPTIONS };
  for (const id of OPTION_IDS) {
    const value = source[id];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') {
      throw new IllegalActionError(`Option « ${id} » : booléen attendu`);
    }
    options[id] = value;
  }
  return options;
}

export interface GameSetup {
  playerCount: number;
  options?: unknown;
  /** Graine optionnelle stockée pour traçabilité/rejouabilité. Le rng injecté reste la source d'aléa. */
  seed?: string;
}

/** Crée une partie. Le premier joueur est tiré au sort via le rng injecté (déterministe). */
export function createGame(setup: GameSetup, rng: Rng): GameState {
  const { playerCount } = setup;
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 8) {
    throw new IllegalActionError(`Nombre de joueurs invalide : ${String(playerCount)}`);
  }
  const options = sanitizeOptions(setup.options);
  const decks = options.deuxJeux ? 2 : 1;
  const deck = shuffleDeck(createDeck(decks), rng);

  // Distribution équitable : round-robin depuis le premier joueur.
  const hands: Card[][] = Array.from({ length: playerCount }, () => []);
  const first = rng.nextInt(playerCount);
  for (let i = 0; i < deck.length; i++) {
    const seat = (first + i) % playerCount;
    hands[seat]!.push(deck[i]!);
  }

  return {
    options,
    playerCount,
    turn: first,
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
    retard: new Array(playerCount).fill(0),
    eliminated: new Array(playerCount).fill(false),
    winner: null,
    seed: setup.seed ?? '',
    actionCount: 0,
  };
}

export function applyAction(
  state: GameState,
  action: Action,
  rng: Rng,
  actor?: number,
): GameStep {
  switch (action.type) {
    case 'pose': return applyPose(state, rng, actor);
    case 'slap': return applySlap(state, rng, actor, action.retard);
    case 'timeout-pose': return applyTimeoutPose(state, rng);
    case 'timeout-defi': return applyTimeoutDefi(state, rng);
    case 'forfait': return applyForfait(state, action.seat);
  }
}

function nextActiveSeat(state: GameState, from: number): number {
  for (let i = 1; i <= state.playerCount; i++) {
    const seat = (from + i * state.direction) % state.playerCount;
    const adj = seat < 0 ? seat + state.playerCount : seat;
    if (!(state.eliminated[adj] ?? false)) return adj;
  }
  return from;
}

function applyPose(state: GameState, rng: Rng, actor: number | undefined): GameStep {
  if (actor === undefined) throw new IllegalActionError('Acteur manquant');
  if (actor !== state.turn) throw new IllegalActionError('Ce n\'est pas votre tour de poser');
  if (state.phase !== 'pose' && state.phase !== 'defi') {
    throw new IllegalActionError('Pose impossible dans cette phase');
  }
  if (state.hands[actor]!.length === 0) throw new IllegalActionError('Main vide');
  return doPose(state, actor, rng, false);
}

function doPose(
  state: GameState,
  actor: number,
  _rng: Rng,
  _forced: boolean,
): GameStep {
  const hand = state.hands[actor]!;
  if (hand.length === 0) throw new IllegalActionError('Main vide');

  // Prendre la carte du dessus (dernier élément).
  const card = hand[hand.length - 1]!;
  const newHand = hand.slice(0, -1);
  const newHands = state.hands.map((h, i) => (i === actor ? newHand : h));
  const newPile = [...state.pile, card];
  const events: GameEvent[] = [{ type: 'card-placed', seat: actor, card }];

  // Détection figure → défi (si figuresPaient et pas déjà en défi).
  const rank = rankOf(card);
  if (state.options.figuresPaient && state.phase !== 'defi' && isFigure(rank)) {
    const defiSeat = nextActiveSeat(state, actor);
    const tries = triesFor(rank);
    return {
      state: {
        ...state,
        hands: newHands,
        pile: newPile,
        phase: 'defi',
        turn: defiSeat,            // B4 : c'est au defiSeat de poser, pas au challenger
        challenger: actor,
        defiSeat,
        defiTriesLeft: tries,
        defiRank: rank,
        actionCount: state.actionCount + 1,
      },
      events: [...events, { type: 'defi-started', challenger: actor, defiSeat, rank, tries }],
    };
  }

  // Pendant un défi : la carte est-elle une figure qui relance ?
  if (state.phase === 'defi' && state.options.figuresPaient) {
    if (isFigure(rank)) {
      // Relay : le poseur devient nouveau challenger, le suivant doit répondre.
      const newChallenger = actor;
      const newDefiSeat = nextActiveSeat(state, actor);
      const tries = triesFor(rank);
      return {
        state: {
          ...state,
          hands: newHands,
          pile: newPile,
          turn: newDefiSeat,        // B4 : c'est au nouveau defiSeat de répondre
          challenger: newChallenger,
          defiSeat: newDefiSeat,
          defiTriesLeft: tries,
          defiRank: rank,
          actionCount: state.actionCount + 1,
        },
        events: [...events, { type: 'defi-relayed', newChallenger, rank, tries }],
      };
    }
    // Carte non-figure : décrémente les essais.
    const triesLeft = state.defiTriesLeft - 1;
    if (triesLeft <= 0) {
      // Défi échoué : le challenger ramasse le tas.
      return resolveDefiFailed(state, newHands, newPile, events);
    }
    // Le défi continue, c'est au même defiSeat de poser encore.
    return {
      state: {
        ...state, hands: newHands, pile: newPile, defiTriesLeft: triesLeft,
        actionCount: state.actionCount + 1,
      },
      events,
    };
  }

  // Phase pose normale : détecter les déclencheurs.
  const triggers = detectTriggers(newPile, state.burned, state.options);
  if (triggers.length > 0) {
    return {
      state: {
        ...state, hands: newHands, pile: newPile, phase: 'tap-window',
        actionCount: state.actionCount + 1,
      },
      events: [...events, { type: 'trigger-revealed', trigger: triggers[0]!, cards: newPile.slice(-4) }],
    };
  }

  // Pas de déclencheur : avancer le tour + éliminations éventuelles.
  // Correction [1] : on calcule les éliminations AVANT nextActiveSeat, sinon
  // un siège à main vide (non encore marqué, e.g. ancien defiSeat vidé en défi)
  // peut être choisi comme prochain turn puis marqué éliminé → turn sur éliminé.
  const intermediateState = { ...state, hands: newHands, pile: newPile, actionCount: state.actionCount + 1 };
  const { eliminated, events: elimEvents } = checkEliminations(state, intermediateState);
  const withElim = { ...intermediateState, eliminated };
  const nextTurn = nextActiveSeat(withElim, actor);
  const nextState = { ...withElim, turn: nextTurn };
  const overCheck = checkGameOver(nextState);
  return {
    state: { ...nextState, phase: overCheck.phase, winner: overCheck.winner },
    events: [...events, { type: 'turn-passed', seat: nextTurn }, ...elimEvents, ...overCheck.events],
  };
}

function resolveDefiFailed(state: GameState, newHands: readonly (readonly Card[])[], newPile: readonly Card[], events: GameEvent[]): GameStep {
  const challenger = state.challenger!;
  const won = [...newPile, ...state.burned];
  // Au FOND de la main (R13), pas sur le dessus : on pose `hand[length - 1]`,
  // donc la fin du tableau est le dessus. Ajouter les cartes gagnées à la fin
  // faisait reposer au coup suivant la carte qu'on venait tout juste de
  // ramasser — le même valet revenait trois fois de suite.
  const handsAfter = newHands.map((h, i) => (i === challenger ? [...won, ...h] : h));
  const nextState = { ...state, hands: handsAfter, pile: [], burned: [], turn: challenger };
  const { eliminated, events: elimEvents } = checkEliminations(state, nextState);
  const overCheck = checkGameOver({ ...nextState, eliminated });
  return {
    state: {
      ...nextState,
      eliminated,
      // Après un défi (échec ou timeout), on revient en pose — pas en defi.
      // checkGameOver préserve l'ancienne phase si >1 actif, donc on l'ignore
      // et fixe explicitement (cohérent avec applySlap cas 1).
      phase: overCheck.winner !== null ? 'over' : 'pose',
      challenger: null, defiSeat: null, defiTriesLeft: 0, defiRank: null,
      slapWinner: challenger, winner: overCheck.winner, actionCount: state.actionCount + 1,
    },
    events: [...events, { type: 'defi-failed', winner: challenger }, { type: 'pile-won', winner: challenger, count: won.length }, ...elimEvents, ...overCheck.events],
  };
}

function checkEliminations(prev: GameState, next: GameState): { eliminated: boolean[]; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const eliminated = [...next.eliminated];
  for (let i = 0; i < next.playerCount; i++) {
    const wasEmpty = prev.eliminated[i] ?? false;
    const isEmpty = next.hands[i]!.length === 0;
    if (!wasEmpty && isEmpty) {
      eliminated[i] = true;
      events.push({ type: 'player-eliminated', seat: i });
    }
  }
  return { eliminated, events };
}

function checkGameOver(state: GameState): { phase: GameState['phase']; winner: number | null; events: GameEvent[] } {
  const activeSeats: number[] = [];
  for (let i = 0; i < state.playerCount; i++) {
    if (state.hands[i]!.length > 0) activeSeats.push(i);
  }
  if (activeSeats.length === 1) {
    return { phase: 'over', winner: activeSeats[0]!, events: [{ type: 'game-over', winner: activeSeats[0]! }] };
  }
  return { phase: state.phase, winner: null, events: [] };
}

function applySlap(
  state: GameState,
  _rng: Rng,
  actor: number | undefined,
  retard?: readonly number[],
): GameStep {
  if (actor === undefined) throw new IllegalActionError('Acteur manquant');

  const triggers = detectTriggers(state.pile, state.burned, state.options);
  const retardNow = retard ?? state.retard;

  // --- Cas 1 : tap gagnant (fenêtre ouverte + déclencheur actif) ---
  if (state.phase === 'tap-window' && triggers.length > 0) {
    const eliminated = state.eliminated[actor] ?? false;
    const activeCount = state.eliminated.filter((e) => !e).length;
    // Cohérent avec legalMoves : un éliminé ne peut réintégrer que si slapIn ET ≥2 actifs.
    if (eliminated && (!state.options.slapIn || activeCount < 2)) {
      throw new IllegalActionError('slap-in indisponible');
    }
    const won = [...state.pile, ...state.burned];
    // Au fond de la main (R13), voir la note de `resolveDefiFailed`.
    const newHands = state.hands.map((h, i) => (i === actor ? [...won, ...h] : h));
    const newEliminated = state.eliminated.map((e, i) => (i === actor ? false : e));

    const events: GameEvent[] = [
      { type: 'slap-resolved', winner: actor, retard: retardNow },
      { type: 'pile-won', winner: actor, count: won.length },
    ];
    if (eliminated) events.push({ type: 'slap-in', seat: actor });

    // Bascule par 'resolved' puis 'pose' : on passe par resolved un instant.
    // Les taps suivants arrivent en cas 2 (trop tard) — le moteur les traite
    // sans lever d'erreur (D14), écrit juste le retard + émet slap-resolved.
    const nextState = { ...state, hands: newHands, pile: [], burned: [],
      eliminated: newEliminated, turn: actor, slapWinner: actor, retard: retardNow };
    const overCheck = checkGameOver(nextState);
    if (overCheck.winner !== null) {
      events.push(...overCheck.events);
      return { state: { ...nextState, phase: 'over', winner: overCheck.winner, actionCount: state.actionCount + 1 }, events };
    }
    return { state: { ...nextState, phase: 'pose', actionCount: state.actionCount + 1 }, events };
  }

  // --- Cas 2 : trop tard sur vrai déclencheur (déjà résolu) ---
  const alreadyResolved = state.phase === 'resolved' ||
    (state.phase === 'pose' && state.slapWinner !== null && state.pile.length === 0 && state.burned.length === 0 && triggers.length === 0);
  if (alreadyResolved) {
    return {
      state: { ...state, retard: retardNow, actionCount: state.actionCount + 1 },
      events: [{ type: 'slap-resolved', winner: state.slapWinner ?? actor, retard: retardNow }],
    };
  }

  // --- Cas 3 : faux tap (burn) ---
  const fautifHand = state.hands[actor]!;
  if (fautifHand.length === 0) {
    if (state.eliminated[actor]) {
      throw new IllegalActionError('Un éliminé ne peut pas taper hors déclencheur');
    }
    const newEliminated = state.eliminated.map((e, i) => (i === actor ? true : e));
    // Correction [1] : si le fautif était le turn, avancer au prochain actif
    // (sinon l'invariant « turn sur siège actif » est violé).
    const needNewTurn = actor === state.turn;
    const forState = { ...state, eliminated: newEliminated };
    const newTurn = needNewTurn ? nextActiveSeat(forState, actor) : state.turn;
    const overCheck = checkGameOver({ ...forState, turn: newTurn });
    return {
      state: { ...forState, turn: newTurn, phase: overCheck.phase, winner: overCheck.winner, retard: retardNow, actionCount: state.actionCount + 1 },
      events: [{ type: 'false-slap', seat: actor }, { type: 'player-eliminated', seat: actor }, ...overCheck.events],
    };
  }
  const burnedCard = fautifHand[fautifHand.length - 1]!;
  const newFautifHand = fautifHand.slice(0, -1);
  const newHands = state.hands.map((h, i) => (i === actor ? newFautifHand : h));
  const newBurned = [...state.burned, burnedCard];

  const nextState = { ...state, hands: newHands, burned: newBurned, retard: retardNow };
  const { eliminated, events: elimEvents } = checkEliminations(state, nextState);
  // Correction [1] : si le fautif (maintenant éliminé) était le turn, avancer.
  const fautifNowEliminated = eliminated[actor] ?? false;
  const needNewTurn = fautifNowEliminated && actor === state.turn;
  const forState = { ...nextState, eliminated };
  const newTurn = needNewTurn ? nextActiveSeat(forState, actor) : state.turn;
  const overCheck = checkGameOver({ ...forState, turn: newTurn });
  return {
    state: { ...forState, turn: newTurn, phase: overCheck.phase, winner: overCheck.winner, actionCount: state.actionCount + 1 },
    events: [{ type: 'false-slap', seat: actor }, ...elimEvents, ...overCheck.events],
  };
}
function applyTimeoutPose(state: GameState, rng: Rng): GameStep {
  return doPose(state, state.turn, rng, true);
}

function applyTimeoutDefi(state: GameState, rng: Rng): GameStep {
  if (state.phase !== 'defi') throw new IllegalActionError('Pas de défi en cours');
  return resolveDefiFailed(state, state.hands, state.pile, []);
}
function applyForfait(state: GameState, seat: number): GameStep {
  if (seat < 0 || seat >= state.playerCount) throw new IllegalActionError('Siège invalide');
  const newEliminated = state.eliminated.map((e, i) => (i === seat ? true : e));
  // Les cartes du forfait vont dans burned (conservation, opaque — ne déclenche rien).
  const forfeitCards = state.hands[seat]!;
  const newHands = state.hands.map((h, i) => (i === seat ? [] : h));
  const newBurned = [...state.burned, ...forfeitCards];
  // Si le forfait était le turn, avancer au prochain siège actif.
  const needNewTurn = seat === state.turn;
  const nextTurn = needNewTurn
    ? newEliminated.findIndex((e, i) => i > seat && !e) !== -1
      ? newEliminated.findIndex((e, i) => i > seat && !e)
      : newEliminated.findIndex((e) => !e)
    : state.turn;
  const nextState = {
    ...state, hands: newHands, burned: newBurned, eliminated: newEliminated,
    turn: nextTurn,
  };
  const overCheck = checkGameOver(nextState);
  return {
    state: {
      ...nextState, phase: overCheck.phase, winner: overCheck.winner,
      actionCount: state.actionCount + 1,
    },
    events: [{ type: 'player-eliminated', seat }, ...overCheck.events],
  };
}
