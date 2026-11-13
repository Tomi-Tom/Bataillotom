/**
 * Le budget de temps de Bataillotom.
 *
 * Un seul fichier, parce que ces valeurs doivent rester d'accord entre elles :
 * `SPRING` dit *comment* une chose bouge, `HOLD` dit *combien de temps* une
 * étape reste à l'écran avant la suivante. Une animation de 260 ms sur un état
 * tenu 120 ms serait coupée en plein vol ; les deux tables se relisent donc
 * côte à côte.
 *
 * RÈGLE DE MAISON, écrite ici parce que c'est le seul endroit où on peut la
 * faire respecter : **aucun `hold` au-dessus de 320 ms, sauf `game-over`**, et
 * `card-placed` reste sous 110 ms.
 *
 * Le calcul qui décide de tout le fichier : une bataille corse à 32 cartes,
 * c'est 150 à 400 poses par partie. À 300 ms la pose, on regarde tomber des
 * cartes pendant deux minutes ; à 90 ms, vingt-cinq secondes. Chaque
 * milliseconde inscrite ici est multipliée par le nombre de poses.
 *
 * Second invariant, celui qui tient tout le jeu : **rien de ce qui est écrit
 * ici ne se trouve jamais entre un `pointerdown` et l'`emit('game:slap')`**.
 * Ces durées racontent le passé ; elles ne retardent jamais le présent.
 */

import { PACE, POSE_MS, type GameEvent, type TriggerKind } from '@bataillotom/engine';
import type { Transition } from 'motion/react';

/* ------------------------------------------------------------------ */
/* Mouvement                                                           */
/* ------------------------------------------------------------------ */

export const SPRING = {
  /** Une carte qui se pose sur le tas. Sec, sans rebond mou. */
  card: { type: 'spring', stiffness: 700, damping: 34, mass: 0.5 },
  /** Le tas qui encaisse : micro-mouvement, très raide. */
  settle: { type: 'spring', stiffness: 900, damping: 30, mass: 0.35 },
  /** Un compteur qui roule vers sa nouvelle valeur. */
  count: { type: 'spring', stiffness: 320, damping: 30 },
  /** Une pastille, un badge, un essai de défi. */
  badge: { type: 'spring', stiffness: 480, damping: 22 },
  /** Un panneau qui prend l'attention (fin de partie, salon). */
  panel: { type: 'spring', stiffness: 260, damping: 26 },
} satisfies Record<string, Transition>;

/* ------------------------------------------------------------------ */
/* Les durées nommées                                                  */
/* ------------------------------------------------------------------ */

/** `card-drop` : course de la carte depuis la main de son poseur. */
export const CARD_TRAVEL_MS = 70;
/** `card-drop` : amorti à l'atterrissage. La face est opaque dès la 1re image. */
export const CARD_LAND_MS = 40;
/** `pile-settle` : le tas encaisse la carte, 2 px vers le bas et retour. */
export const PILE_SETTLE_MS = PACE.pileAbsorb;
/** `pile-settle` : l'amplitude du ressaut, en pixels. */
export const PILE_SETTLE_PX = 2;

/**
 * `card-drop` d'un adversaire : 160 ms, le tempo partagé du moteur (vol 130
 * + arrivée 30). À 110 ms et courbe très chargée au départ, la carte faisait
 * 90 % de son trajet en 45 à 60 ms : l'œil voyait une carte apparaître, pas
 * une carte partir d'un siège (audit table, § 1.4). Pour un adversaire, il
 * faut voir QUI a posé.
 */
export const POSE_FLIGHT_MS = POSE_MS;
/** `card-drop` de ma propre pose : immédiat, c'est mon geste. */
export const MY_POSE_FLIGHT_MS = CARD_TRAVEL_MS + CARD_LAND_MS;
/** Échelle de départ d'une carte posée : petite, au bord du siège. */
export const POSE_START_SCALE = 0.35;
/** Courbe de la pose : moins brutale au départ que l'ancienne [0.22, 0.8, 0.24, 1]. */
export const POSE_EASE = [0.3, 0.7, 0.3, 1] as const;

/**
 * `card-slam` — l'inclinaison résiduelle d'une carte posée, en degrés.
 *
 * Personne ne pose une carte droite sur un comptoir : on l'abat. Quatre degrés
 * au maximum, dérivés de la carte elle-même — jamais tirés au sort à chaque
 * rendu, sinon le tas tremble à chaque battement de la file. C'est ce qui
 * distingue un tas de cartes d'une pile de jetons.
 */
export const CARD_TILT_MAX_DEG = 4;
/** `trigger-arm` : montée du liseré sur les cartes du déclencheur. Puis TENU. */
export const TRIGGER_ARM_MS = 70;
/** `tap-ring` : fermeture sèche de l'anneau quand la fenêtre expire (R22). */
export const RING_CLOSE_MS = 90;
/** `tap-press` : enfoncement du tas sous le doigt. */
export const TAP_PRESS_MS = 60;
/** `tap-press` : onde circulaire depuis le point de contact. */
export const TAP_WAVE_MS = 220;
/** `pile-capture` : le tas file vers le siège gagnant. */
export const CAPTURE_MS = 260;
/** `pile-capture` : contraction du tas avant le départ. */
export const CAPTURE_CRUSH_MS = 80;
/** `pile-capture` : décalage entre deux dos de la masse qui part. */
export const CAPTURE_STAGGER_MS = 18;
/** `pile-capture` : nombre maximum de dos rendus dans la masse. */
export const CAPTURE_MAX_BACKS = 6;
/**
 * `pile-capture` : l'échelle d'arrivée du paquet sur le siège. Le paquet
 * partait à taille pleine : six dos de 520×738 px superposés en une seule
 * dalle bleue, identique pour 2 et pour 21 cartes (audit table, § 3).
 */
export const CAPTURE_END_SCALE = 0.28;
/** `pile-capture` : au-delà, le tas se tasse avant de partir, et le siège rebondit plus fort. */
export const CAPTURE_BIG_FROM = PACE.pileWonBounceFrom;
/** `pile-capture` : le temps fort d'une grosse pile, avant le départ. */
export const CAPTURE_BIG_CRUSH_MS = 150;
/** `pile-capture` : écart angulaire maximal de l'éventail, en degrés. */
export const CAPTURE_FAN_MAX_DEG = 16;
/** `seat-catch` : le siège reçoit le tas — rebond et lueur à sa couleur. */
export const SEAT_CATCH_MS = 260;
/** `burn-flight` : la carte du fautif part de SON siège vers les brûlées. */
export const BURN_FLIGHT_MS = PACE.falseSlap;
/** `retard-reveal` : le compteur roule de 0 vers sa valeur. */
export const RETARD_ROLL_MS = 260;
/** `retard-reveal` : temps de lecture du verdict chiffré. */
export const RETARD_HOLD_MS = 900;
/** `retard-reveal` : sortie. Total 1360 ms, entièrement non bloquant. */
export const RETARD_OUT_MS = 200;
/** `false-tap-burn` : la carte s'arrache de la main et part aux brûlées. */
export const BURN_MS = 300;
/** `false-tap-burn` : la secousse d'écran. Le SEUL évènement qui y a droit. */
export const SHAKE_MS = 90;

/**
 * `palm` — l'empreinte de paume, 400 ms.
 *
 * Elle ne s'affiche que sur son propre tas raflé : c'est la trace de la main
 * qu'on vient d'abattre, et elle disparaît en s'élargissant. Plus longue que
 * la secousse, parce qu'elle la prolonge au lieu de la doubler.
 */
export const PALM_MS = 400;
/** `too-late-ghost` : pastille grise, volontairement fade (R20 ne punit rien). */
export const GHOST_IN_MS = 180;
export const GHOST_HOLD_MS = 400;
export const GHOST_OUT_MS = 180;
/** `count-roll` : un compteur de cartes qui roule. Jamais de saut sec. */
export const COUNT_ROLL_MS = 220;
/** `defi-open` : le tas se voile, les pastilles d'essai apparaissent. */
export const DEFI_OPEN_MS = 180;
/** `defi-open` : décalage entre deux pastilles d'essai. */
export const DEFI_PIP_STAGGER_MS = 40;
/** `defi-try-spent` : une pastille s'éteint et se dégonfle. */
export const DEFI_PIP_SPENT_MS = 120;
/** `defi-relay` : les pastilles glissent d'un siège au suivant (R16). */
export const DEFI_RELAY_MS = 200;
/** `defi-fail` : extinction groupée avant la capture (R17). */
export const DEFI_FAIL_MS = 200;
/** `turn-glow` : respiration du siège actif. Amplitude très faible. */
export const TURN_GLOW_MS = 900;
/** `turn-urgent` : les 2 dernières secondes avant la pose d'office (R28). */
export const TURN_URGENT_MS = 2000;
/** `burn-stack-grow` : le cimetière prend une carte. */
export const BURN_GROW_MS = 200;
/** `eliminated` : le siège se désature et se contracte (R23). */
export const ELIMINATED_MS = 400;
/** `slap-in` : un éliminé revient en tapant (R24). Le plus beau retournement. */
export const SLAP_IN_MS = 500;
/** `tap-timeline` : la règle graduée des deux taps. */
export const TIMELINE_IN_MS = 200;
export const TIMELINE_HOLD_MS = 1400;
export const TIMELINE_OUT_MS = 200;
/** `tap-timeline` : largeur de la règle, en millisecondes de jeu. */
export const TIMELINE_SPAN_MS = 500;
/** `game-over` : le seul plein écran autorisé, et il n'arrive qu'une fois. */
export const GAME_OVER_MS = 700;
/** `game-over` : décalage entre deux chiffres du bilan. */
export const GAME_OVER_STAGGER_MS = 60;
/** `ping-pulse` : le point de latence pulse à chaque mesure. */
export const PING_PULSE_MS = 200;

/** Durée de vie d'un message éphémère. */
export const NOTICE_MS = PACE.notice;

/* ------------------------------------------------------------------ */
/* Le temps de pose de chaque évènement du moteur                      */
/* ------------------------------------------------------------------ */

/**
 * Temps de lecture de chaque évènement, en millisecondes.
 *
 * La table est exhaustive **par construction** : `Record<GameEvent['type'],
 * number>` cesse de compiler dès qu'on ajoute un évènement au moteur sans lui
 * donner son temps de pose. C'est le garde-fou qui empêche un treizième
 * évènement d'arriver un jour à l'écran sans que personne n'ait décidé combien
 * de temps il reste.
 *
 * Le plafond est dur : 320 ms hors `game-over`. Voir `tokens.test.ts`, qui
 * échoue si quelqu'un le franchit.
 */
export const HOLD: Record<GameEvent['type'], number> = {
  /**
   * Une carte se pose. L'évènement le plus fréquent du jeu — 150 à 400 fois
   * par partie. La face est lisible dès la première image : on DÉPLACE, on ne
   * révèle pas. Un fondu de 150 ms ici, c'est 150 ms de réflexe volés à toute
   * la table.
   */
  'card-placed': CARD_TRAVEL_MS + CARD_LAND_MS,

  /**
   * Le déclencheur sort. **Le battement le plus important du jeu.** C'est là
   * qu'on lit la paire ; le tas doit rester lisible même si le serveur a déjà
   * changé de phase. C'est ce hold qui répare la fenêtre de 21 ms mesurée à
   * l'audit — le tas ne peut plus disparaître avant d'avoir été vu.
   */
  'trigger-revealed': 320,

  /** Le tap est arbitré : on montre qui a gagné avant que le tas ne parte. */
  'slap-resolved': 200,

  /** Un faux tap : la carte s'arrache et part aux brûlées (R21). */
  'false-slap': BURN_MS,

  /** Un défi s'ouvre (R14) : le tas se voile, les essais apparaissent. */
  'defi-started': 220,

  /** Le défi se propage (R16) : les pastilles glissent d'un siège à l'autre. */
  'defi-relayed': DEFI_RELAY_MS,

  /** Essais épuisés (R17) : extinction, puis le tas file au challenger. */
  'defi-failed': 260,

  /**
   * Le tas change de main. Le paiement du jeu, 20 à 40 fois par partie.
   *
   * Le hold vaut la course des cartes, pas la contraction qui la précède : le
   * `CAPTURE_CRUSH_MS` recouvre la fin du battement précédent, et l'animation
   * a le droit de finir après que la file a rendu la main — elle est
   * entièrement non bloquante. C'est ce qui la garde sous le plafond.
   */
  'pile-won': CAPTURE_MS,

  /** Un éliminé revient en tapant (R24). Il mérite ses 320 ms. */
  'slap-in': 320,

  /** Un joueur tombe à zéro carte (R23). Sobre : ce n'est pas forcément fini. */
  'player-eliminated': 320,

  /**
   * Mort subite (R24 bis) : au plafond. Le bilan de l'écran de fin, qui suit,
   * dit qui avait le plus gros paquet.
   */
  'mort-subite': 320,

  /** Fin de partie (R26). La seule exception au plafond, une fois par partie. */
  'game-over': 1600,

  /**
   * Le tour change de main. Au plancher, volontairement : c'est un état, pas
   * un évènement. Le mettre en scène 300 fois par partie coûterait une minute
   * et demie pour une information que le liseré du siège actif donne déjà.
   */
  'turn-passed': 0,
};

/** Plafond dur de la table `HOLD`, hors fin de partie. Testé. */
export const HOLD_CEILING_MS = 320;


/**
 * Retard maximal toléré par la file d'affichage avant effondrement.
 *
 * Au-delà, le récit ne raconte plus, il traîne : on pose tout d'un coup sur
 * l'état serveur au lieu de rattraper. Une reconnexion, un onglet revenu au
 * premier plan ou une salve de minuteurs serveur périmés produisent exactement
 * ça. Aucune information n'est perdue — les révélations sont appliquées, elles
 * ne sont simplement plus étalées.
 */
//
// 2400 ms et non plus 900 : avec le tempo partagé du serveur, un défi perdu
// se raconte en 940 ms (pose 160, défi 260, ramassage jusqu'à 520), et une
// file qui s'effondrait à 900 sautait exactement ce récit-là.
export const QUEUE_MAX_LAG_MS = 2400;

/**
 * Tempo appliqué quand le système demande moins de mouvement.
 *
 * On ne supprime **aucune** étape : l'ordre des évènements est une
 * information, et un tas qui change de main sans transition passe pour un bug.
 * On pose au lieu d'animer, et on divise le temps par quatre.
 */
export const REDUCED_TEMPO = 0.25;

/** Vrai si le système demande de limiter les animations. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Le tempo de la file, dérivé de la préférence système. */
export function currentTempo(): number {
  return prefersReducedMotion() ? REDUCED_TEMPO : 1;
}

/* ------------------------------------------------------------------ */
/* Les huit sièges                                                     */
/* ------------------------------------------------------------------ */

/**
 * Identité d'un siège.
 *
 * Redondante à dessein. Le verdict de ce jeu est rouge ou vert, sur un feutre
 * vert : le pire couple possible pour une deutéranopie, dans le jeu où la
 * couleur porte toute l'information. Chaque siège porte donc aussi une
 * **initiale** et un **motif** — deux clés non chromatiques, lisibles en noir
 * et blanc comme en plein soleil.
 */
export interface SeatIdentity {
  seat: number;
  /** Teinte pleine du siège. */
  color: string;
  /** La même, assombrie : contour, ombre. */
  shade: string;
  /** Encre lisible posée *sur* la teinte pleine. */
  ink: string;
  /** Nom de la couleur. Sert aux lecteurs d'écran et aux légendes. */
  name: string;
  /** Initiale gravée dans la pastille : première clé non chromatique. */
  mark: string;
  /** Motif de la pastille : seconde clé non chromatique. Classe CSS `motif-*`. */
  motif: 'plein' | 'points' | 'rayures' | 'quadrille' | 'chevrons' | 'anneau' | 'croix' | 'vagues';
}

/** Les huit sièges, dans l'ordre. Huit teintes distinctes en luminance. */
export const SEATS: readonly SeatIdentity[] = [
  // Les huit maillots du vestiaire : couleurs de club, franches, lisibles sur
  // le tableau blanc. Le motif reste la clé non colorée.
  { seat: 0, color: '#F4C21B', shade: '#9c7a08', ink: '#1A1D21', name: 'Jaune', mark: 'A', motif: 'plein' },
  { seat: 1, color: '#C7322B', shade: '#7d1d18', ink: '#FBFBF8', name: 'Rouge', mark: 'B', motif: 'rayures' },
  { seat: 2, color: '#1F4FA0', shade: '#12305f', ink: '#FBFBF8', name: 'Bleu', mark: 'C', motif: 'points' },
  { seat: 3, color: '#2E8B57', shade: '#1a5333', ink: '#FBFBF8', name: 'Vert', mark: 'D', motif: 'quadrille' },
  { seat: 4, color: '#7B4BA6', shade: '#4a2b66', ink: '#FBFBF8', name: 'Violet', mark: 'E', motif: 'chevrons' },
  { seat: 5, color: '#E8742A', shade: '#8f4413', ink: '#1A1D21', name: 'Orange', mark: 'F', motif: 'croix' },
  { seat: 6, color: '#1595A3', shade: '#0c5a63', ink: '#FBFBF8', name: 'Turquoise', mark: 'G', motif: 'vagues' },
  { seat: 7, color: '#B83A6E', shade: '#6e2141', ink: '#FBFBF8', name: 'Grenat', mark: 'H', motif: 'anneau' },
];

/**
 * Identité d'un siège, quel que soit l'entier reçu.
 *
 * Hors bornes on rend le premier siège plutôt que de casser le rendu : un
 * siège aberrant est un bug de protocole, et un écran blanc n'aiderait
 * personne à le diagnostiquer.
 */
export function seatOf(seat: number): SeatIdentity {
  const identity = SEATS[seat];
  if (identity !== undefined) return identity;
  const fallback = SEATS[0];
  if (fallback === undefined) throw new RangeError('Table des sièges vide');
  return fallback;
}

/* ------------------------------------------------------------------ */
/* Les déclencheurs, tels qu'on les nomme à l'écran                    */
/* ------------------------------------------------------------------ */

/**
 * Nom français de chaque déclencheur, et **combien de cartes il éclaire**.
 *
 * Le liseré n'allume que les cartes concernées : la paire en éclaire deux, la
 * suite trois. Éclairer tout le tas ne dirait pas *pourquoi* on peut taper.
 *
 * Exhaustif par construction, comme `HOLD`.
 */
export const TRIGGER_COPY: Record<TriggerKind, { label: string; cards: number }> = {
  paire: { label: 'Paire', cards: 2 },
  sandwich: { label: 'Sandwich', cards: 3 },
  suite: { label: 'Suite', cards: 3 },
  mariage: { label: 'Mariage', cards: 2 },
  topBottom: { label: 'Dessus-dessous', cards: 2 },
  quatreMemes: { label: 'Quatre mêmes', cards: 4 },
};

/* ------------------------------------------------------------------ */
/* Les calques : qui passe au-dessus de qui                            */
/* ------------------------------------------------------------------ */

/**
 * La table des calques z, du feutre vers l'œil. Une seule, et aucun z-index
 * écrit au jugé ailleurs (`tokens.test.ts` y veille).
 *
 * Deux étages, parce que le tas isole ses propres hauteurs (`isolation:
 * isolate` sur `.pile`) : ce qui se range DANS le tas ne se compare jamais à
 * ce qui se range autour.
 *
 * L'anneau de la fenêtre de claque était le premier élément du tas, sans
 * hauteur, sous des cartes à `z-index` 8 à 10 : sa tête démarrait à midi,
 * sous l'éventail, et l'on ne voyait le temps restant qu'au moment où l'arc
 * passait en bas (audit table, § 2.1). Il passe ici au-dessus des cartes.
 */
export const Z = {
  /* --- Dans le tas --- */
  /** L'épaisseur du tas : les cartes enfouies, en tranche sous l'éventail. */
  pileDepth: 1,
  /** L'emplacement du tas vide, dessiné en pointillé. */
  pileEmpty: 2,
  /** L'éventail des trois dernières cartes ; la dernière posée au-dessus. */
  pileCards: 3,
  /** La marque du défi : au-dessus du tas, jamais sur l'index d'une carte. */
  defiMark: 6,
  /** L'anneau de la fenêtre de claque : au-dessus des cartes. */
  ring: 7,
  /** L'onde du geste. */
  wave: 8,

  /* --- Autour du tas --- */
  /** Le centre de la table : tas, légende, bande de verdict. */
  stage: 10,
  /** Les places des adversaires. */
  seats: 20,
  /** Ma bande. */
  mine: 30,
  /** Le gant, l'empreinte et les éclats : au-dessus des sièges, sous les vols. */
  claque: 45,
  /** Toute carte en vol entre une place et le tas : rien ne la recouvre. */
  flight: 50,
  /** Le bouton du son, en haut à droite partout. */
  sound: 80,
  /** L'écran de fin : le seul plein écran du jeu. */
  over: 90,
  /** Les messages éphémères : un refus de revanche doit se lire sur l'écran de fin. */
  notices: 95,
  /** La liaison perdue. */
  offline: 120,
  /** L'exclusion : tant qu'elle est là, rien d'autre ne compte. */
  kicked: 130,
} as const;

export type ZLayer = keyof typeof Z;

/** Le nom CSS d'un calque : `--z-ring` pour `Z.ring`. */
export const zVar = (layer: ZLayer): string => `--z-${layer}`;

/** Publie la table en variables CSS, avant le premier rendu. */
export function applyZTokens(root: HTMLElement = document.documentElement): void {
  for (const [layer, value] of Object.entries(Z)) {
    root.style.setProperty(zVar(layer as ZLayer), String(value));
  }
}
