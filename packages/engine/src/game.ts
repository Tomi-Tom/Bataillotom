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
    case 'tap-window-expired': return applyTapWindowExpired(state, rng);
    case 'forfait': return applyForfait(state, action.seat);
  }
}

/** Un siège peut-il encore poser ? Ni éliminé, ni à main vide. */
function canPlay(state: GameState, seat: number): boolean {
  return !(state.eliminated[seat] ?? false) && (state.hands[seat]?.length ?? 0) > 0;
}

/**
 * Le prochain siège qui peut poser, dans le sens du jeu.
 *
 * On saute les éliminés **et** les mains vides pas encore marquées : un
 * répondant de défi désigné sur une main vide attendait huit secondes une
 * carte qu'il n'avait pas (audit n° 2). Rend `from` si personne d'autre ne peut
 * poser ; l'appelant traite ce cas (fin de partie, ou ramassage).
 */
function nextActiveSeat(state: GameState, from: number): number {
  for (let i = 1; i <= state.playerCount; i++) {
    const seat = (from + i * state.direction) % state.playerCount;
    const adj = seat < 0 ? seat + state.playerCount : seat;
    if (canPlay(state, adj)) return adj;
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
  const placed: GameState = { ...state, hands: newHands, pile: newPile };

  // Détection figure → défi (si figuresPaient et pas déjà en défi).
  const rank = rankOf(card);
  if (state.options.figuresPaient && state.phase !== 'defi' && isFigure(rank)) {
    const defiSeat = nextActiveSeat(placed, actor);
    const tries = triesFor(rank);
    const started: GameState = {
      ...placed,
      phase: 'defi',
      turn: defiSeat,            // B4 : c'est au defiSeat de poser, pas au challenger
      challenger: actor,
      defiSeat,
      defiTriesLeft: tries,
      defiRank: rank,
      actionCount: state.actionCount + 1,
    };
    const startEvents: GameEvent[] = [...events, { type: 'defi-started', challenger: actor, defiSeat, rank, tries }];
    // Personne d'autre ne peut répondre : la figure est imparable.
    if (defiSeat === actor) return resolveDefiFailed(started, newHands, newPile, startEvents);
    return { state: started, events: startEvents };
  }

  // Pendant un défi : la carte est-elle une figure qui relance ?
  if (state.phase === 'defi' && state.options.figuresPaient) {
    if (isFigure(rank)) {
      // Relay : le poseur devient nouveau challenger, le suivant doit répondre.
      const newChallenger = actor;
      const newDefiSeat = nextActiveSeat(placed, actor);
      const tries = triesFor(rank);
      const relayed: GameState = {
        ...placed,
        turn: newDefiSeat,        // B4 : c'est au nouveau defiSeat de répondre
        challenger: newChallenger,
        defiSeat: newDefiSeat,
        defiTriesLeft: tries,
        defiRank: rank,
        actionCount: state.actionCount + 1,
      };
      const relayEvents: GameEvent[] = [...events, { type: 'defi-relayed', newChallenger, rank, tries }];
      if (newDefiSeat === actor) return resolveDefiFailed(relayed, newHands, newPile, relayEvents);
      return { state: relayed, events: relayEvents };
    }
    // Carte non-figure : décrémente les essais.
    const triesLeft = state.defiTriesLeft - 1;
    // Défi échoué : plus d'essai, ou plus de carte pour essayer (audit n° 2 —
    // la table attendait huit secondes une carte que le répondant n'avait pas).
    if (triesLeft <= 0 || newHand.length === 0) {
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
  return passTurn(placed, actor, events);
}

/**
 * Passe la main au suivant qui peut poser, après avoir marqué les mains vides
 * et vérifié la fin de partie. Les éliminations viennent **avant** le choix du
 * suivant, sinon une main vide pas encore marquée pourrait recevoir le tour.
 */
function passTurn(state: GameState, from: number, events: GameEvent[]): GameStep {
  const intermediateState = { ...state, actionCount: state.actionCount + 1 };
  const { eliminated, events: elimEvents } = checkEliminations(state, intermediateState);
  const withElim = { ...intermediateState, eliminated };
  const nextTurn = nextActiveSeat(withElim, from);
  const nextState = { ...withElim, turn: nextTurn };
  const overCheck = checkGameOver(nextState);
  return {
    state: {
      ...nextState,
      phase: overCheck.winner !== null ? 'over' : 'pose',
      winner: overCheck.winner,
    },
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
  // Celui qui ramasse a des cartes : il n'est plus éliminé, quoi qu'on ait
  // marqué pendant qu'il attendait (audit n° 3).
  const before = { ...state, eliminated: state.eliminated.map((e, i) => (i === challenger ? false : e)) };
  const nextState = { ...before, hands: handsAfter, pile: [], burned: [], turn: challenger };
  const { eliminated, events: elimEvents } = checkEliminations(before, nextState);
  const overCheck = checkGameOver({ ...nextState, eliminated });
  return {
    state: {
      ...nextState,
      eliminated,
      // Après un défi (échec ou timeout), on revient en pose — pas en defi.
      phase: overCheck.winner !== null ? 'over' : 'pose',
      challenger: null, defiSeat: null, defiTriesLeft: 0, defiRank: null,
      slapWinner: challenger, winner: overCheck.winner, actionCount: state.actionCount + 1,
    },
    events: [...events, { type: 'defi-failed', winner: challenger }, { type: 'pile-won', winner: challenger, count: won.length }, ...elimEvents, ...overCheck.events],
  };
}

/** Marque éliminés les sièges dont la main vient de se vider. */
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
    const unmarked = state.eliminated.map((e, i) => (i === actor ? false : e));

    const events: GameEvent[] = [
      { type: 'slap-resolved', winner: actor, retard: retardNow },
      { type: 'pile-won', winner: actor, count: won.length },
    ];
    if (eliminated) events.push({ type: 'slap-in', seat: actor });

    // Le tas gagné annule un éventuel défi en cours : le tappeur repart.
    const base = { ...state, eliminated: unmarked };
    const nextState = { ...base, hands: newHands, pile: [], burned: [],
      turn: actor, slapWinner: actor, retard: retardNow,
      challenger: null, defiSeat: null, defiTriesLeft: 0, defiRank: null };
    // Le poseur du déclencheur a pu y laisser sa dernière carte : il est
    // marqué maintenant, la fenêtre étant close.
    const { eliminated: afterElim, events: elimEvents } = checkEliminations(base, nextState);
    events.push(...elimEvents);
    const withElim = { ...nextState, eliminated: afterElim };
    const overCheck = checkGameOver(withElim);
    if (overCheck.winner !== null) {
      events.push(...overCheck.events);
      return { state: { ...withElim, phase: 'over', winner: overCheck.winner, actionCount: state.actionCount + 1 }, events };
    }
    return { state: { ...withElim, phase: 'pose', actionCount: state.actionCount + 1 }, events };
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
  // Seul le fautif peut en sortir éliminé : marquer ici toutes les mains vides
  // éliminait aussi un challenger qui attendait l'issue de son défi, et la
  // partie devenait infinie (audit n° 3).
  const fautifHand = state.hands[actor]!;
  if (fautifHand.length === 0) {
    if (state.eliminated[actor]) {
      throw new IllegalActionError('Un éliminé ne peut pas taper hors déclencheur');
    }
    return eliminateFautif(state, actor, state.hands, state.burned, retardNow);
  }
  const burnedCard = fautifHand[fautifHand.length - 1]!;
  const newFautifHand = fautifHand.slice(0, -1);
  const newHands = state.hands.map((h, i) => (i === actor ? newFautifHand : h));
  const newBurned = [...state.burned, burnedCard];
  if (newFautifHand.length > 0 || state.challenger === actor) {
    // Un challenger qui brûle sa dernière carte reste en lice : son défi
    // peut encore lui rapporter le tas.
    return {
      state: { ...state, hands: newHands, burned: newBurned, retard: retardNow, actionCount: state.actionCount + 1 },
      events: [{ type: 'false-slap', seat: actor }],
    };
  }
  return eliminateFautif(state, actor, newHands, newBurned, retardNow);
}

/** Le fautif d'un faux tap n'a plus de carte : il sort, et lui seul. */
function eliminateFautif(
  state: GameState,
  actor: number,
  hands: readonly (readonly Card[])[],
  burned: readonly Card[],
  retard: readonly number[],
): GameStep {
  const eliminated = state.eliminated.map((e, i) => (i === actor ? true : e));
  let next: GameState = { ...state, hands, burned, eliminated, retard, actionCount: state.actionCount + 1 };
  const events: GameEvent[] = [{ type: 'false-slap', seat: actor }, { type: 'player-eliminated', seat: actor }];
  // Le fautif tenait le tour : il passe au suivant qui peut poser.
  if (actor === state.turn && (state.phase === 'pose' || state.phase === 'defi')) {
    const turn = nextActiveSeat(next, actor);
    next = state.phase === 'defi' ? { ...next, turn, defiSeat: turn } : { ...next, turn };
    // En défi, si le nouveau répondant est le challenger lui-même, personne
    // ne peut plus répondre : le challenger ramasse.
    if (state.phase === 'defi' && turn === state.challenger) {
      return resolveDefiFailed(next, next.hands, next.pile, events);
    }
  }
  const overCheck = checkGameOver(next);
  if (overCheck.winner !== null) {
    return {
      state: { ...next, phase: 'over', winner: overCheck.winner },
      events: [...events, ...overCheck.events],
    };
  }
  return { state: next, events };
}

/**
 * Pose d'office (R28). Une main vide ne lève plus : le tour passe. C'est une
 * minuterie qui l'appelle, et une erreur avalée là figeait la table.
 */
function applyTimeoutPose(state: GameState, rng: Rng): GameStep {
  if (state.phase !== 'pose' && state.phase !== 'defi') {
    throw new IllegalActionError('Pose d\'office impossible dans cette phase');
  }
  if (state.hands[state.turn]!.length === 0) {
    if (state.phase === 'defi') return resolveDefiFailed(state, state.hands, state.pile, []);
    return passTurn(state, state.turn, []);
  }
  return doPose(state, state.turn, rng, true);
}

function applyTimeoutDefi(state: GameState, _rng: Rng): GameStep {
  if (state.phase !== 'defi') throw new IllegalActionError('Pas de défi en cours');
  return resolveDefiFailed(state, state.hands, state.pile, []);
}

/**
 * Fin de fenêtre sans gagnant (R22).
 *
 * Avant, le serveur forçait la phase à `pose` puis une pose d'office du joueur
 * au tour : s'il venait de poser sa dernière carte, le moteur levait « Main
 * vide », l'erreur était avalée, et la table restait en `tap-window` sans
 * minuterie (audit n° 1). Désormais : éliminations, fin de partie, puis le
 * joueur au tour rejoue d'office s'il a des cartes, sinon le suivant pose.
 */
function applyTapWindowExpired(state: GameState, rng: Rng): GameStep {
  if (state.phase !== 'tap-window') throw new IllegalActionError('Aucune fenêtre de tap ouverte');
  const closed: GameState = { ...state, phase: 'pose' };
  const { eliminated, events } = checkEliminations(state, closed);
  const withElim: GameState = { ...closed, eliminated };
  const over = checkGameOver(withElim);
  if (over.winner !== null) {
    return {
      state: { ...withElim, phase: 'over', winner: over.winner, actionCount: state.actionCount + 1 },
      events: [...events, ...over.events],
    };
  }
  if (canPlay(withElim, state.turn)) {
    // Comportement historique (R22) : le même joueur rejoue, d'office.
    const step = doPose(withElim, state.turn, rng, true);
    return { state: step.state, events: [...events, ...step.events] };
  }
  const turn = nextActiveSeat(withElim, state.turn);
  return {
    state: { ...withElim, turn, actionCount: state.actionCount + 1 },
    events: [...events, { type: 'turn-passed', seat: turn }],
  };
}

function applyForfait(state: GameState, seat: number): GameStep {
  if (seat < 0 || seat >= state.playerCount) throw new IllegalActionError('Siège invalide');
  const newEliminated = state.eliminated.map((e, i) => (i === seat ? true : e));
  // Les cartes du forfait vont dans burned (conservation, opaque — ne déclenche rien).
  const forfeitCards = state.hands[seat]!;
  const newHands = state.hands.map((h, i) => (i === seat ? [] : h));
  const newBurned = [...state.burned, ...forfeitCards];
  let nextState: GameState = {
    ...state, hands: newHands, burned: newBurned, eliminated: newEliminated,
  };
  // Si le forfait tenait le tour, il passe au suivant qui peut poser.
  if (seat === state.turn) nextState = { ...nextState, turn: nextActiveSeat(nextState, seat) };
  // En défi, le forfait du challenger annule le défi, celui du répondant
  // passe la réponse au suivant.
  if (state.phase === 'defi' && seat === state.challenger) {
    nextState = { ...nextState, phase: 'pose', challenger: null, defiSeat: null, defiTriesLeft: 0, defiRank: null };
  } else if (state.phase === 'defi' && seat === state.defiSeat) {
    nextState = { ...nextState, defiSeat: nextState.turn };
  }
  const overCheck = checkGameOver(nextState);
  return {
    state: {
      ...nextState, phase: overCheck.winner !== null ? 'over' : nextState.phase, winner: overCheck.winner,
      actionCount: state.actionCount + 1,
    },
    events: [{ type: 'player-eliminated', seat }, ...overCheck.events],
  };
}
