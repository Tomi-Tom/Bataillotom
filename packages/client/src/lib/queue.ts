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
  type Beat as StepBeat,
  type Card,
  type GameEvent,
  type GameView,
  type Rank,
} from '@bataillotom/engine';

import { HOLD, QUEUE_MAX_LAG_MS } from '../anim/tokens.js';
import { armedIndices, triggerIndices, triggerLabel } from './table.js';

/** Ce que le serveur envoie : un évènement, et la vue finale du pas. */
export interface EventPayload {
  event: GameEvent;
  view: GameView;
  /**
   * Le tas juste après CET évènement, quand le serveur le publie.
   *
   * Point de branchement de la branche `consistance-moteur` : les évènements y
   * portent l'état du tas à chaque étape. Tant qu'il manque, la file le
   * reconstruit elle-même à partir du tas qu'elle a déjà raconté — jamais à
   * partir de la vue finale, qui ment sur les étapes intermédiaires.
   */
  pile?: readonly Card[];
  /**
   * La place de l'évènement dans le récit du pas, publiée par le serveur :
   * le tas, les brûlées et les mains APRÈS cet évènement, et sa durée
   * d'affichage (`engine/src/pacing.ts`). Absent d'un ancien serveur : la
   * file retombe alors sur sa propre reconstruction et sur `HOLD`.
   */
  beat?: StepBeat;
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
  /** Les cartes de face qu'on voyait au moment du départ (trois au plus). */
  cards: readonly Card[];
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
  /**
   * Le défi tel qu'il est raconté. Lu dans la vue, il s'affichait avant la
   * figure qui l'ouvre : « Défi Roi » au-dessus d'un tas sans Roi.
   */
  defi: StageDefi | null;
}

export interface StageDefi {
  rank: Rank;
  /** Celui qui doit répondre. */
  seat: number;
  /** Celui qui a posé la figure. */
  challenger: number | null;
  triesLeft: number;
}

function defiOf(view: GameView): StageDefi | null {
  if (view.defiRank === null || view.defiSeat === null || view.phase === 'over') return null;
  return { rank: view.defiRank, seat: view.defiSeat, challenger: view.challenger, triesLeft: view.defiTriesLeft };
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
  defi: null,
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
    defi: defiOf(view),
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
 * Le tas tel qu'il est juste après l'évènement, du point de vue du récit.
 *
 * `before` est le tas que la file a déjà raconté. Trois sources, dans cet
 * ordre de confiance :
 *
 *  1. le tas publié par le serveur avec l'évènement (`payload.pile`) ;
 *  2. la vue finale, si elle est encore cohérente avec l'évènement — la carte
 *     posée est bien sur le dessus ;
 *  3. sinon, le tas raconté, prolongé de l'évènement. C'est le cas du défi
 *     perdu : la vue finale a déjà donné le tas au gagnant.
 *
 * Sans tas raconté (`before` absent : première vue, tests unitaires), on garde
 * la vue finale telle quelle.
 */
export function pileAfter(payload: EventPayload, before?: readonly Card[]): readonly Card[] {
  const { event, view } = payload;
  if (payload.pile !== undefined) return payload.pile;
  if (payload.beat !== undefined) return payload.beat.pile;
  switch (event.type) {
    case 'card-placed': {
      if (view.pile[view.pile.length - 1] === event.card) return view.pile;
      return before === undefined ? view.pile : [...before, event.card];
    }
    case 'trigger-revealed':
      if (before !== undefined && before.length > 0) return before;
      return view.pile.length > 0 ? view.pile : event.cards;
    case 'pile-won':
      return [];
    default:
      return before ?? view.pile;
  }
}

/**
 * Découpe une charge utile serveur en battements.
 *
 * Fonction pure au sens qui compte — elle ne lit que ses arguments et ne
 * touche à rien — et c'est elle qui porte tout le rythme du jeu, donc c'est
 * elle qu'on teste. `tempo` la comprime sans jamais supprimer d'étape :
 * l'ordre des évènements est une information, pas un effet.
 */
export function expand(payload: EventPayload, tempo = 1, before?: readonly Card[]): Beat[] {
  const { event, view } = payload;
  // La durée du serveur fait foi : ses robots attendent la fin du récit avant
  // de rejouer. Seule exception, la révélation du déclencheur, que le client
  // tient plus longtemps — la fenêtre reste ouverte bien au-delà, et c'est le
  // moment qu'il faut avoir lu.
  const served = payload.beat?.holdMs;
  const base =
    served === undefined
      ? HOLD[event.type]
      : event.type === 'trigger-revealed'
        ? Math.max(served, HOLD[event.type])
        : served;
  const hold = scaled(base, tempo);
  const counts = {
    handCounts: payload.beat?.handCounts ?? view.handCounts,
    burnedCount: payload.beat?.burnedCount ?? view.burnedCount,
  };
  const rest = truthStage(view);
  const beats: Beat[] = [];

  switch (event.type) {
    case 'card-placed': {
      // On DÉPLACE la carte, on ne la révèle pas : sa face est opaque dès la
      // première image. Un fondu de 150 ms ici, c'est 150 ms de réflexe volés
      // à toute la table, 150 à 400 fois par partie.
      //
      // Le tas dessiné est celui d'APRÈS la pose, pas celui de la fin du pas.
      // Quand la carte fait échouer un défi, la vue finale a déjà un tas vide :
      // la recopier effaçait la carte qui venait de perdre le défi, et l'écran
      // restait vide 370 ms avant le ramassage (audit table, § 1.2).
      const pile = pileAfter(payload, before);
      const top = pile[pile.length - 1];
      const consistent = top === event.card;
      beats.push({
        event,
        patch: {
          pile,
          handCounts: counts.handCounts,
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
      const pile = pileAfter(payload, before);
      const indices = triggerIndices(event.trigger, Math.max(pile.length, event.cards.length));
      beats.push({
        event,
        patch: {
          pile,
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
      //
      // Le vol part des cartes qu'on voyait : on les lui confie, puis le tas se
      // vide dans le même battement. Le garder dessiné sous le vol faisait
      // partir le tas en double.
      beats.push({
        event,
        patch: {
          pile: [],
          defi: null,
          capture: {
            winner: event.winner,
            count: event.count,
            cards: (before ?? view.pile).slice(-3),
            key: nextKey(),
          },
          armed: [],
          armedLabel: null,
          lastWinner: event.winner,
          // Les mains ne changent qu'à l'ARRIVÉE du paquet (battement suivant
          // ou clôture) : le compteur du gagnant roule quand les cartes le
          // touchent, pas quand elles partent.
          burnedCount: counts.burnedCount,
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
          burnedCount: counts.burnedCount,
          handCounts: counts.handCounts,
        },
        hold,
      });
      break;

    case 'defi-started':
      // Le défi s'annonce quand sa figure est sur le tas, pas avant.
      beats.push({
        event,
        patch: {
          armed: [],
          armedLabel: null,
          drop: null,
          defi: { rank: event.rank, seat: event.defiSeat, challenger: event.challenger, triesLeft: event.tries },
        },
        hold,
      });
      break;

    case 'defi-relayed':
      beats.push({
        event,
        patch: {
          armed: [],
          armedLabel: null,
          drop: null,
          defi: {
            rank: event.rank,
            seat: view.defiSeat ?? event.newChallenger,
            challenger: event.newChallenger,
            triesLeft: event.tries,
          },
        },
        hold,
      });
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
   * attente derrière un récit. Elle ne touche JAMAIS à la scène : la scène
   * appartient à la file, et à elle seule (audit table, § 1.3).
   */
  applyTruth: (view: GameView, timing?: TruthTiming) => void;
  /**
   * Joue un battement : la scène avance.
   *
   * `rattrapage` vaut vrai quand le battement est appliqué d'un coup par un
   * effondrement, sans être étalé : il se montre, mais il ne sonne pas.
   */
  playBeat: (beat: Beat, rattrapage?: boolean) => void;
  /**
   * Signale que le récit a du retard.
   *
   * Purement informatif — aucun composant n'a le droit de s'en servir pour
   * désactiver quoi que ce soit. Il alimente au plus un liseré discret.
   */
  setLagging: (lagging: boolean) => void;
}

/** L'horloge du serveur, quand le message la porte (`StatePayload`). */
export interface TruthTiming {
  serverNow: number;
  deadline: { kind: 'tap' | 'turn' | 'defi'; at: number; durationMs: number } | null;
}

/** Le battement de clôture d'une vue : la scène rejoint la vérité. */
export function closureBeat(view: GameView): Beat {
  return { event: null, patch: truthStage(view), hold: 0 };
}

/** L'horloge d'une charge utile, si elle la porte en entier. */
export function timingOf(payload: Partial<TruthTiming>): TruthTiming | undefined {
  if (typeof payload.serverNow !== 'number') return undefined;
  return { serverNow: payload.serverNow, deadline: payload.deadline ?? null };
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
  push: (payload: EventPayload & Partial<TruthTiming>) => void;
  /**
   * Une vue sans évènement (`room:state`, accusé d'entrée, revanche, fin).
   *
   * La vérité est posée tout de suite ; la scène la rejoint tout de suite si
   * la file est au repos, sinon à la fin du récit en cours — jamais au milieu.
   */
  settle: (view: GameView, timing?: TruthTiming) => void;
  /** Vrai quand plus rien n'est à raconter : aucun battement en attente ni en cours. */
  idle: () => boolean;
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
  /** Le tas à la fin de ce qui est déjà mis en file, ou `null` au repos. */
  let narrated: readonly Card[] | null = null;
  /** Le tas de la dernière vérité reçue : la scène au repos le dessine. */
  let truthPile: readonly Card[] | null = null;

  const isIdle = (): boolean => beats.length === 0 && cancel === null;

  /**
   * Une seule clôture, à la fin de ce qui reste à raconter.
   *
   * Chaque charge utile en apportait une, et toutes portaient la vue FINALE du
   * pas : la clôture du `card-placed` d'un défi perdu remettait le tas à vide
   * avant même que `defi-failed` et `pile-won` ne soient joués. Une clôture en
   * attente est donc remplacée par celle de la vérité plus récente.
   */
  const dropPendingClosures = (): void => {
    beats = beats.filter((beat) => beat.event !== null);
  };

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
    for (const beat of rest) sink.playBeat(beat, true);
    narrated = null;
    setLagging(false);
  };

  const advance = (): void => {
    cancel = null;
    const beat = beats.shift();
    if (beat === undefined) {
      holdingProtected = false;
      narrated = null;
      setLagging(false);
      return;
    }
    sink.playBeat(beat);
    holdingProtected = isProtected(beat);
    if (beats.length === 0) {
      narrated = null;
      setLagging(false);
      return;
    }
    cancel = schedule(advance, beat.hold);
  };

  return {
    push(payload) {
      // Canal vérité : d'abord, tout de suite, sans condition.
      sink.applyTruth(payload.view, timingOf(payload));

      const wasIdle = isIdle();
      const before = narrated ?? truthPile ?? undefined;
      truthPile = payload.view.pile;
      const expanded = expand(payload, tempo, before);
      narrated = pileAfter(payload, before);
      dropPendingClosures();
      beats.push(...expanded);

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
    settle(view, timing) {
      sink.applyTruth(view, timing);
      truthPile = view.pile;
      if (isIdle()) {
        sink.playBeat(closureBeat(view));
        return;
      }
      dropPendingClosures();
      beats.push(closureBeat(view));
    },
    idle: isIdle,
    clear() {
      if (cancel) cancel();
      cancel = null;
      beats = [];
      narrated = null;
      holdingProtected = false;
      setLagging(false);
    },
    lagMs,
    pending() {
      return beats.length;
    },
  };
}
