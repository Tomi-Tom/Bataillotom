/**
 * La file d'affichage de Bataillotom — à DEUX canaux.
 *
 * ══ INVARIANT, à lire avant de toucher à ce fichier ═══════════════════════
 *
 *   Rien de ce module ne se trouve jamais entre un `pointerdown` et
 *   l'`emit('game:slap')`. Aucun `hold`, aucun drapeau, aucune animation en
 *   cours ne peut retarder, neutraliser ou avaler un tap. Si un jour un joueur
 *   perd un tas parce qu'une animation tournait, tout ce travail est perdu.
 *
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Le serveur pousse un `game:event` par évènement du pas, tous porteurs de la
 * MÊME vue finale : les états intermédiaires n'existent pas, et rien n'étale
 * ce qui reste. Mesuré avant ce travail : une fenêtre de tap visible
 * **21 millisecondes** — la paire, le tas gagné et le ramassage arrivaient
 * dans la même image.
 *
 * D'où deux canaux, et pas un :
 *
 *  - le **canal vérité** (`applyTruth`) applique la vue serveur immédiatement,
 *    sans jamais passer par la file : phase, tour, ma main, ouverture de
 *    fenêtre, légalité. C'est ce qui décide de ce que le joueur PEUT faire, et
 *    ça ne se met pas en scène ;
 *  - le **canal récit** (`playBeat`) étale dans le temps ce qui s'est passé :
 *    la carte qui tombe, le déclencheur qu'on tient à l'écran le temps de le
 *    lire, le tas qui change de main, la carte brûlée, le défi qui se relaie.
 *
 * L'affichage a donc le droit d'avoir du retard sur la vérité pour raconter ;
 * il n'a jamais le droit d'en avoir sur ce que le joueur peut faire. C'est
 * exactement la raison pour laquelle la file de Yamstom — qui pose
 * `setSyncing(true)` et neutralise les actions le temps du récit — n'est pas
 * copiable ici : correcte au tour par tour, elle volerait des millisecondes au
 * réflexe.
 *
 * Dernière règle : quand le récit prend plus de {@link QUEUE_MAX_LAG_MS} de
 * retard — reconnexion, onglet revenu au premier plan, salve de minuteurs
 * serveur périmés — il s'effondre d'un coup sur l'état serveur au lieu de
 * rattraper. Aucune information n'est perdue : les révélations sont toutes
 * appliquées, elles cessent seulement d'être étalées.
 */

import {
  detectTriggers,
  type Card,
  type GameEvent,
  type GameView,
} from '@bataillotom/engine';

import { HOLD, QUEUE_MAX_LAG_MS } from '../anim/tokens.js';
import { armedIndices, triggerIndices, triggerLabel } from './table.js';

/** Ce que le serveur envoie : un évènement, et la vue finale du pas. */
export interface EventPayload {
  event: GameEvent;
  view: GameView;
}

/* ------------------------------------------------------------------ */
/* La scène                                                            */
/* ------------------------------------------------------------------ */

/** Une carte qui vient d'être posée et court encore vers le tas. */
export interface Drop {
  seat: number;
  card: Card;
  /** Change à chaque pose : c'est ce qui relance l'animation sans remontage. */
  key: number;
}

/** Le tas qui change de main. Un seul code, trois destinations (6, 7, 11). */
export interface Capture {
  winner: number;
  count: number;
  key: number;
}

/** Un évènement ponctuel attaché à un siège : brûlée, élimination, retour. */
export interface SeatFlash {
  seat: number;
  key: number;
}

/**
 * Ce que l'écran dessine.
 *
 * Distinct de `GameView` à dessein : la vue est la vérité du serveur, la scène
 * est ce qu'on en montre à cet instant. Elles se rejoignent dès que le récit a
 * fini de raconter, et le battement de clôture s'en charge — c'est ce qui rend
 * la file auto-réparatrice après une reconnexion.
 */
export interface Stage {
  pile: readonly Card[];
  burnedCount: number;
  handCounts: readonly number[];
  /** Positions du tas éclairées par un déclencheur. Vide = rien d'armé. */
  armed: readonly number[];
  /** Nom du déclencheur, pour l'annonce vocale. */
  armedLabel: string | null;
  drop: Drop | null;
  capture: Capture | null;
  burn: SeatFlash | null;
  slapIn: SeatFlash | null;
  eliminated: SeatFlash | null;
  /** Dernier gagnant d'un tas : marque dorée persistante sur son siège. */
  lastWinner: number | null;
}

export const EMPTY_STAGE: Stage = {
  pile: [],
  burnedCount: 0,
  handCounts: [],
  armed: [],
  armedLabel: null,
  drop: null,
  capture: null,
  burn: null,
  slapIn: null,
  eliminated: null,
  lastWinner: null,
};

/**
 * La scène qui reflète fidèlement une vue, sans aucun effet en cours.
 *
 * C'est l'état de repos : le battement de clôture de chaque charge utile y
 * ramène l'écran. Les déclencheurs sont recalculés depuis le tas et les
 * options — jamais devinés, jamais anticipés : `armed` n'est peuplé que si le
 * serveur a effectivement ouvert la fenêtre.
 */
export function truthStage(view: GameView): Stage {
  const kinds = view.phase === 'tap-window' ? detectTriggers(view.pile, [], view.options) : [];
  return {
    pile: view.pile,
    burnedCount: view.burnedCount,
    handCounts: view.handCounts,
    armed: armedIndices(kinds, view.pile.length),
    armedLabel: triggerLabel(kinds),
    drop: null,
    capture: null,
    burn: null,
    slapIn: null,
    eliminated: null,
    lastWinner: view.slapWinner,
  };
}

/* ------------------------------------------------------------------ */
/* Les battements                                                      */
/* ------------------------------------------------------------------ */

/**
 * Une étape d'affichage.
 *
 * `event` est l'évènement mis en scène, ou `null` pour le battement de clôture
 * qui recale la scène sur l'état du serveur. `hold` dit combien de temps ce
 * battement reste avant le suivant.
 */
export interface Beat {
  event: GameEvent | null;
  /** Ce que ce battement change à la scène. Fusionné, jamais remplacé. */
  patch: Partial<Stage>;
  hold: number;
}

/** Un battement dure au moins un souffle, jamais zéro — sauf s'il vaut déjà zéro. */
function scaled(ms: number, tempo: number): number {
  if (ms <= 0) return 0;
  return Math.max(1, Math.round(ms * tempo));
}

/** Compteur de clés d'animation : il relance un mouvement sans remonter un nœud. */
let flashKey = 0;
const nextKey = (): number => (flashKey += 1);

/**
 * Découpe une charge utile serveur en battements.
 *
 * Fonction pure au sens qui compte — elle ne lit que ses arguments et ne
 * touche à rien — et c'est elle qui porte tout le rythme du jeu, donc c'est
 * elle qu'on teste. `tempo` la comprime sans jamais supprimer d'étape :
 * l'ordre des évènements est une information, pas un effet.
 */
export function expand(payload: EventPayload, tempo = 1): Beat[] {
  const { event, view } = payload;
  const hold = scaled(HOLD[event.type], tempo);
  const rest = truthStage(view);
  const beats: Beat[] = [];

  switch (event.type) {
    case 'card-placed': {
      // On DÉPLACE la carte, on ne la révèle pas : sa face est opaque dès la
      // première image. Un fondu de 150 ms ici, c'est 150 ms de réflexe volés
      // à toute la table, 150 à 400 fois par partie.
      const top = view.pile[view.pile.length - 1];
      const consistent = top === event.card;
      beats.push({
        event,
        patch: {
          pile: view.pile,
          handCounts: view.handCounts,
          // Le déclencheur ne s'allume pas encore : il a son propre battement,
          // et rien ne doit signaler un coup avant que la carte soit lisible.
          armed: [],
          armedLabel: null,
          drop: consistent ? { seat: event.seat, card: event.card, key: nextKey() } : null,
          capture: null,
        },
        hold,
      });
      break;
    }

    case 'trigger-revealed': {
      // LE battement du jeu. On tient les cartes du déclencheur à l'écran, même
      // si le serveur a déjà changé de phase : c'est ici que se répare la
      // fenêtre de 21 ms mesurée à l'audit.
      const indices =
        view.phase === 'tap-window'
          ? triggerIndices(event.trigger, view.pile.length)
          : triggerIndices(event.trigger, Math.max(view.pile.length, event.cards.length));
      beats.push({
        event,
        patch: {
          pile: view.pile.length > 0 ? view.pile : event.cards,
          armed: indices,
          armedLabel: triggerLabel([event.trigger]),
          drop: null,
        },
        hold,
      });
      break;
    }

    case 'slap-resolved':
      // Le verdict avant le vol : on voit d'abord QUI a gagné, le tas part
      // ensuite. Les deux dans la même image ne se lisent pas.
      beats.push({
        event,
        patch: { lastWinner: event.winner, drop: null },
        hold,
      });
      break;

    case 'pile-won':
      // Le paiement du jeu, 20 à 40 fois par partie. La main est rendue à
      // 0 ms — la partie a déjà repris quand les cartes finissent leur course.
      beats.push({
        event,
        patch: {
          capture: { winner: event.winner, count: event.count, key: nextKey() },
          armed: [],
          armedLabel: null,
          lastWinner: event.winner,
        },
        hold,
      });
      break;

    case 'false-slap':
      // La sanction se voit sur les cartes, pas dans un texte : la carte du
      // dessus s'arrache et part visiblement aux brûlées (R21).
      beats.push({
        event,
        patch: {
          burn: { seat: event.seat, key: nextKey() },
          burnedCount: view.burnedCount,
          handCounts: view.handCounts,
        },
        hold,
      });
      break;

    case 'defi-started':
    case 'defi-relayed':
      // Un compte se dessine, il ne se rédige pas : les pastilles d'essai sont
      // portées par la vue (`defiTriesLeft`), le battement ne fait que laisser
      // le temps de les voir apparaître ou glisser d'un siège à l'autre.
      beats.push({ event, patch: { armed: [], armedLabel: null, drop: null }, hold });
      break;

    case 'defi-failed':
      beats.push({ event, patch: { armed: [], armedLabel: null, lastWinner: event.winner }, hold });
      break;

    case 'player-eliminated':
      beats.push({ event, patch: { eliminated: { seat: event.seat, key: nextKey() } }, hold });
      break;

    case 'slap-in':
      beats.push({ event, patch: { slapIn: { seat: event.seat, key: nextKey() } }, hold });
      break;

    case 'game-over':
      beats.push({ event, patch: { armed: [], armedLabel: null }, hold });
      break;

    case 'turn-passed':
      // Un état, pas un évènement. Au plancher : le mettre en scène 300 fois
      // par partie coûterait une minute et demie pour une information que le
      // liseré du siège actif donne déjà.
      beats.push({ event, patch: {}, hold });
      break;
  }

  // Clôture : la scène rejoint la vérité. C'est ce battement qui rend la file
  // auto-réparatrice — après une reconnexion ou un évènement manqué, l'écran
  // revient sur l'état du serveur sans qu'on ait rien à réconcilier.
  beats.push({ event: null, patch: rest, hold: 0 });
  return beats;
}

/* ------------------------------------------------------------------ */
/* La file                                                             */
/* ------------------------------------------------------------------ */

export interface QueueSink {
  /**
   * Pose la vue du serveur. Appelée **immédiatement**, hors de tout minutage.
   *
   * C'est le canal vérité : ce que le joueur peut faire ne se met jamais en
   * attente derrière un récit.
   */
  applyTruth: (view: GameView) => void;
  /** Joue un battement : la scène avance. */
  playBeat: (beat: Beat) => void;
  /**
   * Signale que le récit a du retard.
   *
   * Purement informatif — aucun composant n'a le droit de s'en servir pour
   * désactiver quoi que ce soit. Il alimente au plus un liseré discret.
   */
  setLagging: (lagging: boolean) => void;
}

/** Planificateur, sous forme de fonction qui rend son propre annulateur. */
export type Scheduler = (run: () => void, ms: number) => () => void;

const defaultScheduler: Scheduler = (run, ms) => {
  const id = setTimeout(run, ms);
  return () => clearTimeout(id);
};

export interface DisplayQueueOptions {
  tempo?: number;
  scheduler?: Scheduler;
  /** Retard toléré avant effondrement. Exposé pour les tests. */
  maxLagMs?: number;
}

export interface DisplayQueue {
  push: (payload: EventPayload) => void;
  /** Vide la file sans jouer la suite : changement de table, déconnexion. */
  clear: () => void;
  /** Retard cumulé encore à jouer, en millisecondes. */
  lagMs: () => number;
  /** Battements encore en attente. */
  pending: () => number;
}

export function createDisplayQueue(
  sink: QueueSink,
  options: DisplayQueueOptions = {},
): DisplayQueue {
  const tempo = options.tempo ?? 1;
  const schedule = options.scheduler ?? defaultScheduler;
  const maxLag = options.maxLagMs ?? QUEUE_MAX_LAG_MS;

  let beats: Beat[] = [];
  let cancel: (() => void) | null = null;
  let lagging = false;
  /** Le battement en cours de lecture est protégé : on ne l'écourte pas. */
  let holdingProtected = false;

  const lagMs = (): number => beats.reduce((total, beat) => total + beat.hold, 0);

  /**
   * Deux évènements ne se sautent jamais : ni comme cause d'un effondrement,
   * ni comme victime de celui d'un autre.
   *
   * `trigger-revealed` parce que c'est LE battement du jeu ; `game-over` parce
   * que plus rien ne se joue. Mesuré en jouant : sans la seconde moitié de ce
   * garde-fou, un `pile-won` arrivé trop vite emportait la révélation en cours
   * de lecture, et le déclencheur retombait sous les 300 ms à l'écran.
   */
  const isProtected = (beat: Beat): boolean =>
    beat.event?.type === 'trigger-revealed' || beat.event?.type === 'game-over';

  /** Vrai tant qu'un battement protégé est en attente ou en cours de lecture. */
  const protectedBusy = (): boolean => holdingProtected || beats.some(isProtected);

  const setLagging = (value: boolean): void => {
    if (value === lagging) return;
    lagging = value;
    sink.setLagging(value);
  };

  /**
   * Effondrement : on applique tout ce qui restait, sans l'étaler.
   *
   * On pose au lieu d'animer. C'est exactement la même politique que sous
   * `prefers-reduced-motion` : aucune étape n'est retirée, parce qu'un tas qui
   * change de main sans transition passe pour un bug et que l'ordre des
   * évènements est une information.
   */
  const collapse = (): void => {
    if (cancel) cancel();
    cancel = null;
    const rest = beats;
    beats = [];
    holdingProtected = false;
    for (const beat of rest) sink.playBeat(beat);
    setLagging(false);
  };

  const advance = (): void => {
    cancel = null;
    const beat = beats.shift();
    if (beat === undefined) {
      holdingProtected = false;
      setLagging(false);
      return;
    }
    sink.playBeat(beat);
    holdingProtected = isProtected(beat);
    if (beats.length === 0) {
      setLagging(false);
      return;
    }
    cancel = schedule(advance, beat.hold);
  };

  return {
    push(payload) {
      // Canal vérité : d'abord, tout de suite, sans condition.
      sink.applyTruth(payload.view);

      const wasIdle = beats.length === 0 && cancel === null;
      beats.push(...expand(payload, tempo));

      // Deux évènements ne s'effondrent jamais.
      //
      // `game-over` parce que plus rien ne se joue : un retard n'y coûte rien.
      // `trigger-revealed` parce que c'est LE battement du jeu — mesuré en
      // jouant, un effondrement tombé dessus a réduit la lecture du
      // déclencheur à 12 ms, soit exactement le défaut qu'on répare ici. Le
      // récit peut sauter n'importe quoi, sauf le moment où le joueur doit
      // comprendre pourquoi il a le droit de taper.
      const protege = payload.event.type === 'game-over' || payload.event.type === 'trigger-revealed';
      if (!protege && !protectedBusy() && lagMs() > maxLag) {
        collapse();
        return;
      }

      setLagging(beats.length > 1);
      if (wasIdle) advance();
    },
    clear() {
      if (cancel) cancel();
      cancel = null;
      beats = [];
      holdingProtected = false;
      setLagging(false);
    },
    lagMs,
    pending() {
      return beats.length;
    },
  };
}
