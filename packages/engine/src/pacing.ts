/**
 * Tempo de la table, partagé par le serveur et le client.
 *
 * Le serveur envoie un pas de jeu d'un coup : une carte posée, le défi qui
 * échoue, le tas ramassé. Le client, lui, doit le **raconter** dans le temps —
 * sans quoi la dernière carte d'un défi perdu n'était jamais montrée (audit de
 * la table, constat 1). Et le serveur doit savoir combien dure ce récit, pour
 * qu'un robot ne pose pas pendant que le tas vole encore vers le gagnant.
 *
 * Ce fichier est la seule source de ces durées, d'après le tableau de l'audit
 * des règles (12 nov.). Trois familles de mouvement :
 *
 * - **immédiat** : réponse au geste du joueur (pose, enfoncement, faux tap) ;
 * - **posé** : une information à lire (déclencheur, défi, élimination) ;
 * - **rebond** : un événement à fêter (tas gagné, retour en jeu, victoire).
 *
 * Toutes les valeurs sont en millisecondes.
 */

import type { Card } from './deck.js';
import type { GameEvent, GameState, TriggerKind } from './types.js';

/** Les durées d'affichage, une par moment de la partie. */
export const PACE = {
  /** Vol de la carte de la main au tas (légère arche). Immédiat. */
  poseFlight: 130,
  /** Arrivée de la carte sur le tas. Immédiat. */
  poseLand: 30,
  /** Le tas encaisse la carte. Immédiat. */
  pileAbsorb: 80,
  /** Liseré du déclencheur, puis tenu jusqu'à la fin de la fenêtre. Posé. */
  triggerReveal: 70,
  /** Fenêtre de tap d'une paire, la plus lisible. Posé. */
  tapWindowPaire: 1500,
  /** Fenêtre des autres déclencheurs (sandwich, suite…), plus longs à lire. Posé. */
  tapWindowAutre: 1800,
  /** Enfoncement du tas sous le doigt (onde : 220). Immédiat. */
  tapPress: 60,
  /** Verdict d'une claque : entrée, tenue, sortie. Rebond. */
  verdictIn: 260,
  verdictHold: 900,
  verdictOut: 200,
  /** Ramassage du tas : base, plus tant par carte, plafonné. Rebond. */
  pileWonBase: 260,
  pileWonPerCard: 8,
  pileWonMax: 520,
  /** Au-delà de ce nombre de cartes, le ramassage rebondit à l'arrivée. */
  pileWonBounceFrom: 10,
  /** Faux tap : la carte brûlée glisse hors de la table (secousse : 90). Immédiat. */
  falseSlap: 300,
  /** Ouverture d'un défi. Posé. */
  defiStart: 220,
  /** Un essai de défi consommé, battement sur la dernière pastille. Posé. */
  defiTry: 180,
  /** Défi relayé par une nouvelle figure. Rebond. */
  defiRelay: 200,
  /** Défi perdu : la dernière carte reste lisible avant le ramassage. Posé. */
  defiFailedHold: 260,
  /** Joueur éliminé, compteur qui tombe à 0. Posé. */
  eliminated: 500,
  /** Élimination suivante dans le même pas : elles se chevauchent. */
  eliminatedNext: 150,
  /** Retour en jeu d'un éliminé. Rebond. */
  slapIn: 500,
  /** Mort subite (R24 bis) : les paquets se comptent avant la fin. Posé. */
  mortSubite: 900,
  /** Fin de partie. Rebond. */
  gameOver: 1600,
  /** Message éphémère. Posé. */
  notice: 2500,
} as const;

/** Une pose complète à l'écran : vol puis arrivée. */
export const POSE_MS = PACE.poseFlight + PACE.poseLand;

/** Pose d'office si le joueur au tour ne pose pas (R28). */
export const TURN_TIMEOUT_MS = 8000;
/** Délai d'un défi sans réponse (R31). */
export const DEFI_TIMEOUT_MS = 8000;
/** Anti-spam de la pose et du faux tap, par joueur (R29, R38). */
export const TEMPO_MIN_MS = 400;

/** Durée de la fenêtre de tap selon le déclencheur annoncé (R30). */
export function tapWindowMs(trigger: TriggerKind | null): number {
  return trigger === null || trigger === 'paire' ? PACE.tapWindowPaire : PACE.tapWindowAutre;
}

/** La plus longue fenêtre possible : borne des attentes du serveur. */
export const TAP_WINDOW_MAX_MS = PACE.tapWindowAutre;

/** Durée du ramassage d'un tas de `count` cartes. */
export function pileWonMs(count: number): number {
  return Math.min(PACE.pileWonMax, PACE.pileWonBase + PACE.pileWonPerCard * Math.max(0, count));
}

/** Combien de temps un événement occupe l'écran avant le suivant. */
export function eventHoldMs(event: GameEvent): number {
  switch (event.type) {
    case 'card-placed': return POSE_MS;
    case 'trigger-revealed': return PACE.triggerReveal;
    case 'slap-resolved': return PACE.verdictIn;
    case 'false-slap': return PACE.falseSlap;
    case 'defi-started': return PACE.defiStart;
    case 'defi-relayed': return PACE.defiRelay;
    case 'defi-failed': return PACE.defiFailedHold;
    case 'pile-won': return pileWonMs(event.count);
    case 'slap-in': return PACE.slapIn;
    case 'player-eliminated': return PACE.eliminated;
    case 'mort-subite': return PACE.mortSubite;
    case 'game-over': return PACE.gameOver;
    case 'turn-passed': return 0;
  }
}

/**
 * Durée de chaque événement dans son pas. Plusieurs éliminations d'affilée
 * (un gros tas qui vide trois mains à huit) se chevauchent : en série, elles
 * figeaient la table plus de trois secondes.
 */
export function holdsFor(events: readonly GameEvent[]): number[] {
  return events.map((event, i) =>
    event.type === 'player-eliminated' && events[i - 1]?.type === 'player-eliminated'
      ? PACE.eliminatedNext
      : eventHoldMs(event),
  );
}

/**
 * Durée du récit d'un pas : les événements se jouent **l'un après l'autre**
 * (la carte se pose, puis le défi échoue, puis le tas part).
 */
export function displayHold(events: readonly GameEvent[]): number {
  return holdsFor(events).reduce((a, b) => a + b, 0);
}

/**
 * Un temps du récit : l'événement, quand il commence, combien il dure, et
 * **l'état visible de la table à ce moment-là**.
 */
export interface Beat {
  /** Rang de l'événement dans le pas, à partir de 0. */
  readonly index: number;
  /** Nombre d'événements du pas. */
  readonly count: number;
  /** Début, compté depuis la réception du pas. */
  readonly atMs: number;
  /** Durée d'affichage de cet événement. */
  readonly holdMs: number;
  /** Le tas après cet événement (du dessous au dessus). */
  readonly pile: readonly Card[];
  /** Cartes brûlées après cet événement. */
  readonly burnedCount: number;
  /** Cartes en main de chaque siège après cet événement. */
  readonly handCounts: readonly number[];
}

/**
 * Découpe un pas en temps successifs, chacun avec l'état du tas à son moment.
 *
 * Le moteur rend l'état final : après un défi perdu, le tas y est déjà vide.
 * On rejoue donc les événements sur l'état d'avant, ce qui suffit — chacun dit
 * exactement ce qu'il a fait aux cartes. Le fuzz vérifie que le dernier temps
 * retombe sur l'état final.
 */
export function narrate(before: GameState, events: readonly GameEvent[]): Beat[] {
  let pile: Card[] = [...before.pile];
  let burned = before.burned.length;
  const hands = before.hands.map((h) => h.length);
  const beats: Beat[] = [];
  let at = 0;
  const holds = holdsFor(events);
  events.forEach((event, index) => {
    switch (event.type) {
      case 'card-placed':
        pile = [...pile, event.card];
        hands[event.seat] = Math.max(0, (hands[event.seat] ?? 0) - 1);
        break;
      case 'false-slap':
        if ((hands[event.seat] ?? 0) > 0) {
          hands[event.seat] = hands[event.seat]! - 1;
          burned += 1;
        }
        break;
      case 'pile-won':
        hands[event.winner] = (hands[event.winner] ?? 0) + event.count;
        pile = [];
        burned = 0;
        break;
      case 'player-eliminated':
        // Un forfait jette sa main avec les brûlées ; une élimination
        // ordinaire n'a déjà plus de carte.
        burned += hands[event.seat] ?? 0;
        hands[event.seat] = 0;
        break;
      default:
        break;
    }
    const holdMs = holds[index]!;
    beats.push({ index, count: events.length, atMs: at, holdMs, pile, burnedCount: burned, handCounts: [...hands] });
    at += holdMs;
  });
  return beats;
}
