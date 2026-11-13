/** Types du domaine de la bataille corse, partagés par le moteur, le serveur et le client. */

/** Source d'aléa injectée. Le moteur ne connaît ni Math.random ni horloge. */
export interface Rng {
  nextInt(maxExclusive: number): number;
}

/** Erreur d'action illégale : le serveur la traduit en message au client. */
export class IllegalActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalActionError';
  }
}

/** Accès indexé sûr : un index hors bornes est une erreur de programmation. */
export function elementAt<T>(items: readonly T[], index: number, label: string): T {
  const value = items[index];
  if (value === undefined) {
    throw new RangeError(`${label} hors bornes : ${String(index)}`);
  }
  return value;
}

import type { Card, Rank } from './deck.js';

/** Les dix variantes cochables (huit historiques, plus R18 et R22). */
export interface RoomOptions {
  /** Pénalité figure : As=4, R=3, D=2, V=1, Joker=5. */
  figuresPaient: boolean;
  /** Sandwich (X-Y-X, 3 cartes) déclenche. */
  sandwich: boolean;
  /** Suite de 3 valeurs consécutives déclenche. */
  suite: boolean;
  /** Roi + Dame consécutifs déclenchent. */
  mariage: boolean;
  /** Carte du dessus = carte du dessous du tas déclenche. */
  topBottom: boolean;
  /** 4 cartes de même valeur d'affilée déclenchent. */
  quatreMemes: boolean;
  /** Un éliminé peut revenir en tapant. */
  slapIn: boolean;
  /** 2 paquets de 32 (64 cartes). */
  deuxJeux: boolean;
  /**
   * R18 : les déclencheurs comptent aussi pendant un défi (usage courant de la
   * bataille corse). La claque gagnante annule le défi ; si personne ne tape,
   * le défi reprend là où il en était. Désactivée : règle maison D5, taper en
   * défi brûle une carte.
   */
  claqueEnDefi: boolean;
  /**
   * R22 : à l'expiration d'une fenêtre, le joueur suivant prend la main.
   * Désactivée : le joueur qui a révélé le déclencheur rejoue d'office.
   */
  suivantApresFenetre: boolean;
}

/** Phase courante de la partie. 5 valeurs (spec 3.1). */
export type Phase = 'pose' | 'defi' | 'tap-window' | 'resolved' | 'over';

/** Déclencheur de tap reconnu par le moteur. */
export type TriggerKind =
  | 'paire'
  | 'sandwich'
  | 'suite'
  | 'mariage'
  | 'topBottom'
  | 'quatreMemes';

/** État complet d'une partie. JSON simple immuable, aucune classe/fonction. */
export interface GameState {
  readonly options: RoomOptions;
  readonly playerCount: number;
  /** Siège du joueur courant (celui qui pose). */
  readonly turn: number;
  readonly direction: 1 | -1;
  /** Paquets face cachée, index par siège. */
  readonly hands: readonly (readonly Card[])[];
  /** Tas central, du dessous (index 0) au dessus (dernier). */
  readonly pile: readonly Card[];
  /** Cartes brûlées (faux taps), opaques, ne déclenchent rien. */
  readonly burned: readonly Card[];
  readonly phase: Phase;
  /** Siège du poseur de figure (phase defi). */
  readonly challenger: number | null;
  /** Siège qui doit répondre à la figure. */
  readonly defiSeat: number | null;
  /** Tentatives restantes (4/3/2/1/5). */
  readonly defiTriesLeft: number;
  /** Rang de la figure qui a lancé le défi. */
  readonly defiRank: Rank | null;
  /** Dernier siège à avoir gagné un tas. */
  readonly slapWinner: number | null;
  /** Retard en ms de chaque siège au dernier tap résolu. */
  readonly retard: readonly number[];
  /** true si le siège est éliminé (plus de cartes). */
  readonly eliminated: readonly boolean[];
  /** Siège vainqueur quand phase === 'over'. */
  readonly winner: number | null;
  readonly seed: string;
  /** Compteur monotone (anti exactement-simultané). */
  readonly actionCount: number;
  /**
   * Cartes posées depuis la distribution (mort subite, R24 bis). Absent d'un état sauvé
   * avant le 13 novembre : on compte alors à partir de zéro.
   */
  readonly poses?: number;
}

export type Action =
  | { type: 'pose' }
  | { type: 'slap'; retard?: readonly number[] }
  | { type: 'timeout-pose' }
  | { type: 'timeout-defi' }
  /**
   * La fenêtre de tap s'est fermée sans que personne la gagne (R22). Le
   * serveur, qui tient l'horloge, l'annonce ; le moteur décide de la suite :
   * éliminations, fin de partie, puis qui pose.
   */
  | { type: 'tap-window-expired' }
  | { type: 'forfait'; seat: number };

export type GameEvent =
  | { type: 'card-placed'; seat: number; card: Card }
  | { type: 'trigger-revealed'; trigger: TriggerKind; cards: readonly Card[] }
  | { type: 'slap-resolved'; winner: number; retard: readonly number[] }
  | { type: 'false-slap'; seat: number }
  | { type: 'defi-started'; challenger: number; defiSeat: number; rank: Rank; tries: number }
  | { type: 'defi-relayed'; newChallenger: number; rank: Rank; tries: number }
  | { type: 'defi-failed'; winner: number }
  | { type: 'pile-won'; winner: number; count: number }
  | { type: 'slap-in'; seat: number }
  | { type: 'player-eliminated'; seat: number }
  /**
   * La partie atteint le seuil de mort subite (R24 bis) : le plus gros paquet
   * gagne. `counts` : les mains à cet instant ; `tied` : départagé au sort.
   */
  | { type: 'mort-subite'; winner: number; counts: readonly number[]; tied: boolean }
  | { type: 'game-over'; winner: number }
  | { type: 'turn-passed'; seat: number };

export interface GameStep {
  state: GameState;
  events: GameEvent[];
}

export type LegalMoveKind = 'pose' | 'slap' | 'stand-in';

export interface LegalMove {
  kind: LegalMoveKind;
}
