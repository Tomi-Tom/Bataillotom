/**
 * Les calculs de la table, sans React et sans réseau.
 *
 * Trois familles cohabitent ici, et elles ont une propriété commune : ce sont
 * des **faits**. On dit quelles cartes forment le déclencheur ; on ne dit
 * jamais qu'il faut taper, et on n'allume rien avant que la carte soit
 * lisible. Toute aide qui signalerait un déclencheur en avance serait un bot
 * déguisé en interface, et détruirait le jeu.
 *
 * La plus dense des trois est `tapVerdict` : c'est la fonction qui décide, à
 * partir de ce que le joueur voyait au moment de son geste et de ce que le
 * serveur lui répond, laquelle des cinq issues il vient de vivre. Elle est
 * pure exprès — c'est la logique la plus chargée en règles de tout le client,
 * et la seule qu'on ne peut pas se permettre de vérifier à l'œil.
 */

import {
  NATURAL_RANK_ORDER,
  MORT_SUBITE_POSES,
  mortSubiteDans,
  rankOf,
  retourOuvert,
  suitOf,
  type Card,
  type GameView,
  type Phase,
  type Rank,
  type SeatInfo,
  type Suit,
  type TriggerKind,
} from '@bataillotom/engine';

import { TRIGGER_COPY } from '../anim/tokens.js';

/* ------------------------------------------------------------------ */
/* Les cartes, telles qu'on les lit                                    */
/* ------------------------------------------------------------------ */

/**
 * L'index de rang, tel qu'il s'écrit en français sur la carte.
 *
 * C'est l'unique information qui compte : les règles disent que les enseignes
 * ne déclenchent JAMAIS rien (R7–R12). Elles n'ont donc aucun droit au centre
 * de la carte, et se réduisent à un sigle en coin.
 */
const RANK_LABELS: Record<Rank, string> = {
  '7': '7',
  '8': '8',
  '9': '9',
  '10': '10',
  J: 'V',
  Q: 'D',
  K: 'R',
  A: 'A',
};

const RANK_NAMES: Record<Rank, string> = {
  '7': 'Sept',
  '8': 'Huit',
  '9': 'Neuf',
  '10': 'Dix',
  J: 'Valet',
  Q: 'Dame',
  K: 'Roi',
  A: 'As',
};

const SUIT_NAMES: Record<Suit, string> = {
  S: 'Pique',
  H: 'Cœur',
  D: 'Carreau',
  C: 'Trèfle',
};

const SUIT_SYMBOLS: Record<Suit, string> = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣',
};

export function rankLabel(card: Card): string {
  return RANK_LABELS[rankOf(card)];
}

export function rankLabelOf(rank: Rank): string {
  return RANK_LABELS[rank];
}

export function rankName(rank: Rank): string {
  return RANK_NAMES[rank];
}

export function suitSymbol(card: Card): string {
  return SUIT_SYMBOLS[suitOf(card)];
}

/** Vrai pour cœur et carreau : l'index se dessine en rouge. */
export function isRedSuit(card: Card): boolean {
  const suit = suitOf(card);
  return suit === 'H' || suit === 'D';
}

/** Description complète pour les lecteurs d'écran (« As de Pique »). */
export function cardName(card: Card): string {
  return `${RANK_NAMES[rankOf(card)]} de ${SUIT_NAMES[suitOf(card)]}`;
}

/** Ordre naturel du rang, pour dire de combien deux cartes se suivent. */
export function rankOrder(card: Card): number {
  return NATURAL_RANK_ORDER[rankOf(card)];
}

/* ------------------------------------------------------------------ */
/* Les sièges autour du tas                                            */
/* ------------------------------------------------------------------ */

/**
 * Les adversaires, dans l'ordre où le tour leur reviendra.
 *
 * En rangée et jamais en arc de cercle : à huit joueurs un arc devient
 * illisible, et la rangée se comprime proprement. L'ordre de rotation plutôt
 * que l'ordre des numéros de siège, parce que ce qui intéresse le joueur est
 * « qui pose après moi », pas « qui s'appelle 3 ».
 */
export function opponentOrder(playerCount: number, mySeat: number): number[] {
  if (playerCount <= 1) return [];
  const seats: number[] = [];
  for (let step = 1; step < playerCount; step++) {
    seats.push((mySeat + step) % playerCount);
  }
  return seats;
}

/** Les adversaires répartis autour du tas : flanc gauche, haut, flanc droit. */
export interface SeatLayout {
  /** Du plus proche de moi (en bas) au plus loin. */
  readonly left: readonly number[];
  /** De gauche à droite. */
  readonly top: readonly number[];
  /** Du plus loin (en haut) au plus proche de moi. */
  readonly right: readonly number[];
}

/** Combien de places sur chaque côté, selon le nombre d'adversaires. */
const SIDES: Record<number, readonly [number, number, number]> = {
  0: [0, 0, 0],
  1: [0, 1, 0],
  2: [1, 0, 1],
  3: [1, 1, 1],
  4: [1, 2, 1],
  5: [2, 1, 2],
  6: [2, 2, 2],
  7: [2, 3, 2],
};

/**
 * Les places autour de la table, dans le sens du jeu.
 *
 * À huit, la rangée unique d'adversaires mesurait 988 px dans 720 : deux
 * sièges étaient cachés sans barre ni indice, et celui qui devait répondre au
 * défi pouvait être hors champ (audit table, § 4.3). En 16:9, la place existe
 * de chaque côté du tas : on s'assied autour, comme à une vraie table.
 *
 * Le joueur qui pose après moi est à ma gauche, en bas du flanc gauche ; le
 * tour remonte ce flanc, traverse le haut de gauche à droite, puis redescend
 * le flanc droit jusqu'à moi. L'ordre des trois listes, mises bout à bout,
 * reste donc l'ordre du jeu — c'est aussi l'ordre de lecture au téléphone,
 * où les trois côtés se replient en rangées.
 */
export function seatLayout(opponents: readonly number[]): SeatLayout {
  const sides = SIDES[opponents.length] ?? [
    Math.ceil((opponents.length - 3) / 2),
    3,
    Math.floor((opponents.length - 3) / 2),
  ];
  const [l, t] = sides;
  return {
    left: opponents.slice(0, l),
    top: opponents.slice(l, l + t),
    right: opponents.slice(l + t),
  };
}

/**
 * Part du paquet total détenue par un siège, entre 0 et 1.
 *
 * C'est le rapport de force, et il doit se lire sans compter : une jauge à la
 * même échelle pour tout le monde répond en un coup d'œil à la seule question
 * qui compte pendant une partie — est-ce que je suis en train de gagner ?
 */
export function gaugeRatio(count: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(1, Math.max(0, count / total));
}

/** Total des cartes en jeu, tas et brûlées comprises. Le dénominateur des jauges. */
export function cardsInPlay(view: GameView): number {
  const inHands = view.handCounts.reduce((sum, count) => sum + count, 0);
  return inHands + view.pile.length + view.burnedCount;
}

/** « 3 cartes », « 1 carte ». */
export function cardsWord(count: number): string {
  return `${String(count)} carte${count > 1 ? 's' : ''}`;
}

/** « 2 essais », « 1 essai ». */
export function triesWord(count: number): string {
  return `${String(count)} essai${count > 1 ? 's' : ''}`;
}

/* ------------------------------------------------------------------ */
/* Les déclencheurs                                                    */
/* ------------------------------------------------------------------ */

/**
 * Les positions du tas qu'un déclencheur éclaire, du dessous au dessus.
 *
 * La paire en éclaire deux, la suite trois, le quatre-mêmes quatre. Éclairer
 * tout le tas ne dirait pas *pourquoi* on a le droit de taper — et c'est
 * précisément ce qu'un joueur doit lire en vision périphérique, à 60 ms, sans
 * fixer.
 *
 * `topBottom` est le seul cas non contigu : le dessus répond au dessous, donc
 * l'index 0 et le dernier.
 */
export function triggerIndices(kind: TriggerKind, pileLength: number): number[] {
  const last = pileLength - 1;
  if (last < 0) return [];
  if (kind === 'topBottom') return pileLength >= 2 ? [0, last] : [last];
  const span = Math.min(TRIGGER_COPY[kind].cards, pileLength);
  const indices: number[] = [];
  for (let offset = span - 1; offset >= 0; offset--) indices.push(last - offset);
  return indices;
}

/** Union des positions éclairées par tous les déclencheurs actifs. */
export function armedIndices(kinds: readonly TriggerKind[], pileLength: number): number[] {
  const set = new Set<number>();
  for (const kind of kinds) {
    for (const index of triggerIndices(kind, pileLength)) set.add(index);
  }
  return [...set].sort((a, b) => a - b);
}

/** Le nom du déclencheur qu'on annonce : le premier détecté, dans l'ordre du moteur. */
export function triggerLabel(kinds: readonly TriggerKind[]): string | null {
  const first = kinds[0];
  return first === undefined ? null : TRIGGER_COPY[first].label;
}

/* ------------------------------------------------------------------ */
/* Le verdict d'un tap                                                 */
/* ------------------------------------------------------------------ */

/**
 * Les cinq issues d'un tap. Trois d'entre elles étaient rendues par le même
 * badge rouge chiffré, ce qui empêchait d'apprendre le jeu.
 */
export type TapOutcome = 'gagne' | 'double' | 'trop-tard' | 'faux-tap' | 'defi';

/** Ce que le joueur voyait à l'instant précis de son geste. */
export interface TapSnapshot {
  phase: Phase;
  /** Un déclencheur était-il visible et la fenêtre ouverte ? */
  armed: boolean;
  /**
   * Le tas venait-il d'être résolu ? Voir {@link alreadyResolved} — sans cette
   * distinction, on annonce « faux tap » là où la règle ne sanctionne rien.
   */
  resolved: boolean;
  /** Temps de réaction mesuré localement, ou `null` si rien n'était armé. */
  reactionMs: number | null;
}

/**
 * Le tas vient d'être emporté, et le tap arrive après la bataille (R20).
 *
 * Condition recopiée **mot pour mot** de `applyAction`, cas 2 : phase
 * `resolved`, ou phase `pose` avec un gagnant désigné, un tas vide, aucune
 * carte brûlée et aucun déclencheur. Vérifié en jouant : sans elle, un tap
 * juste après un tas raflé affichait « FAUX TAP — une carte part aux
 * brûlées » alors que le moteur ne brûlait rien. Annoncer une sanction qui
 * n'a pas lieu est aussi trompeur que la taire.
 *
 * C'est une duplication de règle, assumée : la seule façon de l'éviter serait
 * que l'accusé de `game:slap` porte l'issue arbitrée par le serveur.
 */
export function alreadyResolved(view: GameView, triggers: readonly TriggerKind[]): boolean {
  if (view.phase === 'resolved') return true;
  return (
    view.phase === 'pose' &&
    view.slapWinner !== null &&
    view.pile.length === 0 &&
    view.burnedCount === 0 &&
    triggers.length === 0
  );
}

/** Ce que l'accusé du serveur rapporte, ou `null` s'il n'a rien à dire. */
export interface TapAck {
  won: boolean;
  /**
   * Retard renvoyé par le serveur, en millisecondes.
   *
   * Pour un tap dans la fenêtre, c'est l'écart RÉEL au gagnant : le serveur
   * collecte les taps pendant sa grâce d'arbitrage puis publie les écarts
   * (`resolveTaps`). C'est le « +40 ms » du doublé (audit des règles,
   * n° 11).
   */
  retard: number;
}

export interface TapVerdict {
  outcome: TapOutcome;
  /** Le mot du verdict. Doublé d'une forme, jamais porté par la seule couleur. */
  headline: string;
  /** Ce que ça coûte, en une phrase. */
  detail: string;
  /** Clé non chromatique du verdict. */
  shape: '▲' | '▼' | '●' | '✕' | '⛔';
  /** Le temps de réaction : celui de l'arbitre s'il l'a rendu, sinon mesuré ici. */
  reactionMs: number | null;
  /**
   * L'écart au gagnant, quand on a été doublé : « +40 ms ». Mesuré par le
   * serveur, qui arbitre (R19) ; `null` quand il n'y a rien à comparer.
   */
  ecartMs: number | null;
  /** Vrai si l'issue coûte une carte au joueur (R21). */
  burns: boolean;
  /** Vrai si l'issue mérite une secousse d'écran. Une seule y a droit. */
  shakes: boolean;
}

/**
 * Ce que le joueur vient de vivre, en une valeur.
 *
 * Cinq issues, cinq leçons opposées : « c'est gagné », « sois plus rapide »,
 * « n'insiste pas, c'était fini », « ne tape pas n'importe quand », « pas
 * pendant un défi ». Les fondre dans un même badge rouge chiffré — ce que
 * faisait l'écran précédent — empêche d'apprendre le jeu, donc d'y progresser.
 *
 * L'ordre des tests est l'ordre des règles :
 * 1. R18 — pendant un défi, les déclencheurs sont désactivés ; taper est
 *    interdit et coûte une carte (R21).
 * 2. Le serveur dit qu'on a gagné : c'est gagné, quoi qu'on ait cru voir.
 * 3. Un déclencheur était armé et on n'a pas gagné : on s'est fait doubler.
 *    Aucune sanction — on affiche son propre temps de réaction, mesuré ici.
 * 4. Fenêtre refermée, ou tas fraîchement emporté : trop tard, et R20 ne
 *    punit rien. Le retour doit donc rester fade — on ne punit pas
 *    visuellement ce que la règle ne punit pas.
 * 5. Tout le reste : faux tap, une carte part aux brûlées (R21).
 */
export function tapVerdict(snapshot: TapSnapshot, ack: TapAck | null): TapVerdict {
  if (snapshot.phase === 'defi') {
    return {
      outcome: 'defi',
      headline: 'Pas pendant un défi',
      detail: 'Les déclencheurs sont désactivés — une carte part aux brûlées.',
      shape: '⛔',
      reactionMs: null,
      ecartMs: null,
      burns: true,
      shakes: true,
    };
  }

  if (ack?.won === true) {
    return {
      outcome: 'gagne',
      headline: 'GAGNÉ',
      detail: 'Le tas est à vous.',
      shape: '▲',
      reactionMs: snapshot.reactionMs,
      ecartMs: null,
      burns: false,
      shakes: false,
    };
  }

  if (snapshot.armed && snapshot.phase === 'tap-window') {
    return {
      outcome: 'double',
      headline: 'DOUBLÉ',
      detail: 'Quelqu’un a tapé avant vous. Rien de perdu.',
      shape: '▼',
      reactionMs: snapshot.reactionMs,
      ecartMs: ack !== null && ack.retard > 0 ? ack.retard : null,
      burns: false,
      shakes: false,
    };
  }

  if (snapshot.resolved || snapshot.phase === 'tap-window' || snapshot.phase === 'resolved') {
    return {
      outcome: 'trop-tard',
      headline: 'trop tard',
      detail: 'La fenêtre était refermée. Aucune sanction.',
      shape: '●',
      reactionMs: null,
      ecartMs: null,
      burns: false,
      shakes: false,
    };
  }

  return {
    outcome: 'faux-tap',
    headline: 'FAUX TAP',
    detail: 'Aucun déclencheur — une carte part aux brûlées.',
    shape: '✕',
    reactionMs: null,
    ecartMs: null,
    burns: true,
    shakes: true,
  };
}

/* ------------------------------------------------------------------ */
/* Ce que l'écran a le droit de dire de la phase                       */
/* ------------------------------------------------------------------ */

/**
 * Ce qui se passe, en une phrase, du point de vue d'un siège.
 *
 * Alimente l'unique région vive de l'application. On nomme les gens par leur
 * pseudo : à huit joueurs autour d'un tas, savoir qui vient de rafler est le
 * minimum.
 */
export function phaseSentence(
  view: GameView,
  seat: number,
  nameOf: (seat: number) => string,
): string {
  switch (view.phase) {
    case 'tap-window':
      return 'Déclencheur — tapez !';
    case 'pose':
      return view.turn === seat ? 'À vous de poser.' : `${nameOf(view.turn)} pose.`;
    case 'defi': {
      const defied = view.defiSeat;
      const tries = triesWord(view.defiTriesLeft);
      if (defied === null) return 'Défi en cours.';
      return defied === seat
        ? `Défi : à vous de répondre, ${tries} restants.`
        : `Défi : ${nameOf(defied)} répond, ${tries} restants.`;
    }
    case 'resolved':
      return 'Tas résolu.';
    case 'over':
      return view.winner === seat ? 'Vous gagnez la partie.' : `${nameOf(view.winner ?? 0)} gagne la partie.`;
  }
}

/* ------------------------------------------------------------------ */
/* La bande basse : quoi dire, quoi faire                              */
/* ------------------------------------------------------------------ */

export interface MineCall {
  readonly text: string;
  readonly variant: 'pose' | 'tap' | 'wait' | 'out';
}

/**
 * Le préavis de mort subite (R24 bis) : « Mort subite dans 200 cartes », puis
 * le compte qui descend à chaque pose. Rien tant que la fin est loin, rien
 * une fois la partie finie.
 */
export function mortSubiteLabel(view: GameView): string | null {
  if (view.phase === 'over') return null;
  const reste = mortSubiteDans(view);
  if (reste === null) return null;
  return reste === 1 ? 'Mort subite à la prochaine carte' : `Mort subite dans ${String(reste)} cartes`;
}

/**
 * La partie s'est-elle finie par mort subite ? Rend alors le paquet du
 * gagnant, que l'écran de fin annonce ; sinon `null`.
 */
export function finParMortSubite(view: GameView): number | null {
  if (view.phase !== 'over' || view.winner === null || view.poses < MORT_SUBITE_POSES) return null;
  return view.handCounts[view.winner] ?? null;
}

/**
 * Ce que dit la bande basse, pour le siège qui la regarde.
 *
 * Le bug d'origine (P1-1) tenait à trois branches qui ne couvraient pas la
 * fenêtre de tap : elle retombait dans « sinon attendre ». Ici chaque phase
 * où il y a un geste à faire porte son mot ; « attendez » ne reste que pour
 * les phases où il n'y a réellement rien à faire.
 */
export function mineCallLabel(view: GameView, seat: number): MineCall {
  const eliminated = view.eliminated[seat] ?? false;
  const myTurn =
    (view.phase === 'pose' && view.turn === seat) ||
    (view.phase === 'defi' && view.defiSeat === seat);
  const canPose = myTurn && view.myHand.length > 0 && !eliminated;

  if (canPose) return { text: 'Posez', variant: 'pose' };
  if (eliminated) {
    return retourOuvert(view)
      ? { text: 'Tapez pour revenir', variant: 'tap' }
      : { text: 'hors jeu', variant: 'out' };
  }
  if (view.phase === 'tap-window') return { text: 'Tapez !', variant: 'tap' };
  return { text: 'attendez', variant: 'wait' };
}

/* ------------------------------------------------------------------ */
/* Le mot du centre : TAPEZ ! ou ATTENDEZ                              */
/* ------------------------------------------------------------------ */

export interface CenterCall {
  /**
   * `tap` : la fenêtre est ouverte et le déclencheur est à l'écran.
   * `turn` : c'est à moi de poser (ou de répondre au défi).
   * `wait` : rien à faire, et surtout pas taper.
   * `over` : la partie est finie, le centre se tait.
   */
  readonly variant: 'tap' | 'turn' | 'wait' | 'over';
  /** Le mot, en grand. */
  readonly word: string;
  /** La raison, en grand aussi quand elle existe : « PAIRE », « SANDWICH »… */
  readonly reason: string | null;
}

/**
 * Ce que le centre de la table crie, juste sous le tas.
 *
 * « ATTENDEZ » et « TAPEZ ! » étaient le même texte gris de 11 px au bout de
 * ma bande, à 700 px du tas ; au centre, la fenêtre ne disait que « PAIRE » en
 * 12 px (audit table, § 2.2). Ce sont pourtant les deux consignes les plus
 * opposées du jeu : l'une fait gagner un tas, l'autre en fait perdre une
 * carte.
 *
 * `TAPEZ !` ne s'affiche que si le déclencheur est DÉJÀ visible (`armed`, la
 * scène) et la fenêtre ouverte (`phase`, la vérité) : jamais avant la carte,
 * sous peine de trahir le coup.
 */
export function centerCall(
  view: GameView,
  armed: readonly number[],
  armedLabel: string | null,
  seat: number,
): CenterCall {
  if (view.phase === 'over') return { variant: 'over', word: '', reason: null };
  const eliminated = view.eliminated[seat] ?? false;
  if (view.phase === 'tap-window' && armed.length > 0 && (!eliminated || retourOuvert(view))) {
    return { variant: 'tap', word: 'Tapez !', reason: armedLabel };
  }
  const myTurn =
    (view.phase === 'pose' && view.turn === seat) ||
    (view.phase === 'defi' && view.defiSeat === seat);
  if (myTurn && view.myHand.length > 0 && !eliminated) {
    return {
      variant: 'turn',
      word: 'À vous',
      reason: view.phase === 'defi' && view.defiRank !== null ? `Défi ${rankName(view.defiRank)}` : 'Posez',
    };
  }
  return { variant: 'wait', word: 'Attendez', reason: null };
}

/* ------------------------------------------------------------------ */
/* Le statut d'un siège : absent, remplacé, ou rien à dire             */
/* ------------------------------------------------------------------ */

/**
 * Ce que dit un siège de sa propre occupation, quand ce n'est pas « présent
 * et humain ». `standIn` — publié par le serveur (R36), jamais lu côté
 * client avant cette fonction (P1-4) — passe avant `connected` : un robot
 * qui tient la place n'est pas « absent », il est là, et il faut le dire.
 */
export function seatStatusLabel(info: SeatInfo | undefined): string | null {
  if (info === undefined || !info.occupied) return null;
  if (info.standIn) return 'remplacé par un robot';
  if (!info.connected) return 'absent';
  return null;
}

/* ------------------------------------------------------------------ */
/* L'accusé du serveur, quel que soit le serveur                       */
/* ------------------------------------------------------------------ */

/** L'accusé d'un tap tel qu'il arrive, champs du nouveau serveur facultatifs. */
export interface ServerSlapAck {
  readonly outcome?: 'gagne' | 'double' | 'trop-tard' | 'faux-tap' | 'ignore' | 'refuse';
  readonly won?: boolean;
  readonly retard?: number;
  readonly brule?: boolean;
  readonly reactionMs?: number | null;
}

/**
 * Le verdict d'un tap, dit par le serveur — et deviné seulement s'il se tait.
 *
 * Le client devinait l'issue (`tapVerdict`) d'après ce qu'il voyait au moment
 * du geste. Deux cas faux (audit des règles, n° 10) : un tap parti pendant la
 * fenêtre mais arrivé après la repose du gagnant BRÛLE une carte, et l'écran
 * disait « DOUBLÉ — Rien de perdu » ; un tap avalé par l'anti-rafale annonçait
 * une carte brûlée qui ne l'était pas.
 *
 * - Nouveau serveur : `outcome` fait foi, `brule` dit s'il en a coûté une
 *   carte, `retard` est l'écart au gagnant, `reactionMs` la réaction retenue
 *   par l'arbitre. `ignore` ne produit aucun badge (`null`).
 * - Ancien serveur : `won` et `retard` seulement. La brûlure se lit alors
 *   dans le `false-slap` de mon siège, arrivé avant l'accusé (`burnedSeen`).
 */
export function verdictFromAck(
  snapshot: TapSnapshot,
  ack: ServerSlapAck | null,
  burnedSeen: boolean,
): TapVerdict | null {
  const outcome = ack?.outcome;
  if (outcome !== undefined) {
    const reaction = typeof ack?.reactionMs === 'number' ? ack.reactionMs : snapshot.reactionMs;
    switch (outcome) {
      case 'gagne':
        return { ...tapVerdict(snapshot, { won: true, retard: 0 }), reactionMs: reaction };
      case 'double':
        return {
          outcome: 'double',
          headline: 'DOUBLÉ',
          detail: 'Quelqu’un a tapé avant vous. Rien de perdu.',
          shape: '▼',
          reactionMs: reaction,
          ecartMs: typeof ack?.retard === 'number' && ack.retard > 0 ? ack.retard : null,
          burns: false,
          shakes: false,
        };
      case 'trop-tard':
        return ack?.brule === true ? lateBurn(snapshot) : tapVerdict({ ...snapshot, resolved: true, armed: false }, null);
      case 'faux-tap':
        return ack?.brule === false
          ? {
              outcome: 'faux-tap',
              headline: 'FAUX TAP',
              detail: 'Plus de carte à brûler : vous êtes hors jeu.',
              shape: '✕',
              reactionMs: null,
              ecartMs: null,
              burns: false,
              shakes: true,
            }
          : snapshot.armed
            ? lateBurn(snapshot)
            : tapVerdict({ ...snapshot, armed: false, resolved: false }, null);
      case 'refuse':
        return {
          outcome: 'trop-tard',
          headline: 'hors jeu',
          detail: 'Ce tap ne compte pas.',
          shape: '●',
          reactionMs: null,
          ecartMs: null,
          burns: false,
          shakes: false,
        };
      case 'ignore':
        return null;
    }
  }

  // Ancien serveur : on devine, mais la brûlure, elle, a été vue.
  if (ack?.won === true) return tapVerdict(snapshot, { won: true, retard: 0 });
  if (burnedSeen) {
    if (snapshot.phase === 'defi') return tapVerdict(snapshot, null);
    return snapshot.armed ? lateBurn(snapshot) : tapVerdict({ ...snapshot, resolved: false }, null);
  }
  const guess = tapVerdict(snapshot, ack === null ? null : { won: false, retard: ack.retard ?? 0 });
  // Rien n'a brûlé : quoi qu'on ait cru voir, ce n'était pas un faux tap.
  if (guess.burns) return tapVerdict({ ...snapshot, resolved: true, armed: false }, null);
  return guess;
}

/** La fenêtre était affichée, mais le tas était déjà reparti : une carte brûle. */
function lateBurn(snapshot: TapSnapshot): TapVerdict {
  return {
    outcome: 'faux-tap',
    headline: 'TROP TARD',
    detail: 'Le tas était déjà reparti : une carte part aux brûlées.',
    shape: '✕',
    reactionMs: snapshot.reactionMs,
    ecartMs: null,
    burns: true,
    shakes: true,
  };
}
