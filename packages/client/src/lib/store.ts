/**
 * L'état du client.
 *
 * Deux étages, et il faut les garder distincts pour comprendre le reste :
 *
 *  - `view` est **la vérité du serveur**. Elle est posée dès la réception,
 *    jamais retardée, et c'est elle qui décide de ce que le joueur peut faire.
 *  - `stage` est **ce qu'on dessine**. La file d'affichage la fait avancer
 *    battement par battement ; elle a le droit d'avoir un peu de retard sur la
 *    vérité pour raconter ce qui vient de se passer.
 *
 * Tout le reste — verdict de tap, échéances, latence, statistiques de fin —
 * est mesuré ici, localement, et n'affiche que ce qui a réellement été mesuré.
 */

import { create } from 'zustand';

import type { GameEvent, GameView, SeatInfo, TapVerdict as ServerVerdict } from '@bataillotom/engine';

import { haptic } from '../anim/haptics.js';
import { NOTICE_MS } from '../anim/tokens.js';
import { DEFI_TIMEOUT_MS, TURN_TIMEOUT_MS, detectTriggers, primaryTrigger, tapWindowMs } from '@bataillotom/engine';

import { deadlineFrom, medianRtt, pushRtt } from './clock.js';
import { localDeadline, noteServerNow, serverNow } from './serverClock.js';
import { EMPTY_STAGE, type Beat, type Stage, type TruthTiming } from './queue.js';
import { cardsWord, phaseSentence, triggerLabel, type TapVerdict } from './table.js';

/* ------------------------------------------------------------------ */
/* Les petits types de l'écran                                         */
/* ------------------------------------------------------------------ */

export interface Notice {
  readonly id: number;
  readonly message: string;
  readonly tone: 'info' | 'error';
  readonly at: number;
}

/** Ce que l'unique région vive énonce. L'`id` force la relecture d'un même texte. */
export interface Live {
  readonly id: number;
  readonly text: string;
}

/** Le verdict d'un tap, tel qu'il s'affiche dans la bande réservée. */
export interface VerdictCard {
  readonly id: number;
  readonly verdict: TapVerdict;
  /** Aller-retour de l'accusé, en millisecondes, ou `null` s'il n'est pas revenu. */
  readonly rttMs: number | null;
}

/**
 * Le verdict public d'un tap, que toute la table lit (audit table, § 2.4) :
 * qui rafle, de combien les autres ont été doublés, qui a tapé à faux.
 */
export interface TableVerdictCard {
  readonly id: number;
  readonly verdict: ServerVerdict;
}

/** L'échéance courante, dans l'horloge locale. */
export interface Deadline {
  readonly kind: 'tap' | 'turn' | 'defi';
  readonly at: number;
  readonly durationMs: number;
}

/** Ce que la partie a produit de chiffrable, mesuré côté joueur. */
export interface Tally {
  /** Temps de réaction retenus, en millisecondes. */
  reactions: number[];
  pilesWon: number;
  pilesDoubled: number;
  falseTaps: number;
  cardsBurned: number;
}

const EMPTY_TALLY: Tally = {
  reactions: [],
  pilesWon: 0,
  pilesDoubled: 0,
  falseTaps: 0,
  cardsBurned: 0,
};

/** Au-delà, les messages se recouvrent au lieu d'informer. */
const MAX_NOTICES = 3;

let sequence = 0;
const nextId = (): number => (sequence += 1);

/* ------------------------------------------------------------------ */
/* L'état                                                              */
/* ------------------------------------------------------------------ */

export interface StoreState {
  connected: boolean;
  /** Le récit a du retard. Informatif : ne désactive jamais rien. */
  lagging: boolean;

  seat: number | null;
  /**
   * Le siège est-il tenu par la connexion **en cours** ?
   *
   * `seat` dit « j'ai une place à cette table » et sert à dessiner l'écran ;
   * celui-ci dit « le serveur sait encore que cette place est la mienne ». Les
   * deux se séparent à chaque coupure : le serveur indexe les sièges par
   * connexion, donc une socket neuve ne me reconnaît pas tant que je n'ai pas
   * représenté mon jeton. Confondre les deux, c'était exactement le bug — le
   * garde de reprise voyait un `seat` non nul, en concluait « déjà assis » et
   * ne redemandait jamais la place. Le joueur restait devant une table figée
   * jusqu'à ce qu'un robot la lui prenne, au bout du délai de grâce.
   */
  seatLive: boolean;
  roomCode: string | null;
  readyStates: boolean[];
  /** Occupation par siège, telle que le serveur la publie. */
  seats: readonly SeatInfo[];
  /** Mon pseudo, mémorisé localement. Le protocole n'en transporte pas. */
  myName: string;

  view: GameView | null;
  stage: Stage;

  live: Live | null;
  notices: Notice[];
  verdict: VerdictCard | null;
  /** Le dernier verdict public, pour tous. */
  tableVerdict: TableVerdictCard | null;
  /** Secousse d'écran en cours : seul le faux tap y a droit. */
  shakeKey: number;
  /** Retour local du geste, posé avant toute réponse du serveur. */
  pressKey: number;

  deadline: Deadline | null;
  /** Mesures d'aller-retour, fenêtre glissante. */
  rttSamples: number[];
  /**
   * Décalage à appliquer aux échéances. Toujours `null` désormais : les
   * échéances sont ramenées dans l'horloge locale dès la réception
   * (`localDeadline`), à partir du `serverNow` et de la `deadline` que porte
   * chaque message d'état.
   */
  clockOffset: number | null;
  /**
   * Heure serveur où la carte du déclencheur est devenue lisible ici : le
   * `vu` du tap, pour l'arbitrage compensé (R33). `null` hors fenêtre.
   */
  triggerSeenAt: number | null;
  /** Heure serveur de la dernière carte dessinée sur le tas. */
  lastCardSeenAt: number | null;

  kickedReason: string | null;
  /** Dernier refus de join, affiché sur l'accueil au lieu du silence. */
  joinError: string | null;

  tally: Tally;

  // --- Mutateurs ---
  setConnected: (connected: boolean) => void;
  setLagging: (lagging: boolean) => void;
  setSeat: (seat: number, code: string) => void;
  setReadyStates: (ready: boolean[]) => void;
  setSeats: (seats: readonly SeatInfo[]) => void;
  setMyName: (name: string) => void;
  setJoinError: (message: string | null) => void;

  /**
   * Canal vérité : appelé dès la réception, hors de tout minutage.
   *
   * Ne touche jamais à `stage` : la scène n'avance que par la file
   * (`display.ts`), battement par battement.
   */
  applyTruth: (view: GameView, timing?: TruthTiming) => void;
  /** Canal récit : un battement de la file. */
  playBeat: (beat: Beat) => void;

  showVerdict: (verdict: TapVerdict, rttMs: number | null) => void;
  showTableVerdict: (verdict: ServerVerdict) => void;
  markPress: () => void;
  recordRtt: (rttMs: number) => void;

  pushNotice: (message: string, tone?: 'info' | 'error') => void;
  dismissNotice: (id: number) => void;
  announce: (text: string) => void;

  setKicked: (reason: string) => void;
  resetTally: () => void;
  reset: () => void;
}

export const useStore = create<StoreState>((set, get) => ({
  connected: false,
  lagging: false,

  seat: null,
  seatLive: false,
  roomCode: null,
  readyStates: [],
  seats: [],
  myName: '',

  view: null,
  stage: EMPTY_STAGE,

  live: null,
  notices: [],
  verdict: null,
  tableVerdict: null,
  shakeKey: 0,
  pressKey: 0,

  deadline: null,
  rttSamples: [],
  clockOffset: null,
  triggerSeenAt: null,
  lastCardSeenAt: null,

  kickedReason: null,
  joinError: null,

  tally: EMPTY_TALLY,

  /**
   * La coupure défait la tenue du siège, et elle seule peut le faire.
   *
   * L'invariant est accroché ici plutôt qu'au gestionnaire d'évènement du
   * client : tant qu'il n'existe qu'un seul chemin pour passer hors ligne, il
   * n'y a qu'un seul endroit où l'on puisse oublier de le défaire. On garde
   * `seat` en revanche — la table doit rester à l'écran pendant les quelques
   * centaines de millisecondes d'une reconnexion, sinon le moindre soubresaut
   * de réseau renverrait le joueur à l'accueil.
   */
  setConnected: (connected) => set(connected ? { connected } : { connected, seatLive: false }),
  setLagging: (lagging) => set({ lagging }),
  // Le serveur vient de confirmer la place sur cette connexion-ci : c'est le
  // seul évènement qui ait le droit de la déclarer tenue.
  setSeat: (seat, roomCode) => set({ seat, roomCode, seatLive: true, joinError: null }),
  setReadyStates: (readyStates) => set({ readyStates }),
  setSeats: (seats) => set({ seats }),
  setMyName: (myName) => set({ myName }),
  setJoinError: (joinError) => set({ joinError }),

  /**
   * La vérité, posée immédiatement.
   *
   * On en profite pour (ré)ancrer l'échéance de la phase courante. Chaque
   * message d'état porte `serverNow` et la `deadline` du serveur : l'échéance
   * est ramenée dans l'horloge locale, et un décompte reste juste après un
   * rechargement ou une reconnexion — il repartait plein (audit des règles,
   * n° 9). Sans horodatage (accusé d'entrée, ancien chemin), on retombe sur
   * l'estimation d'avant : l'instant de réception, moins la moitié du dernier
   * aller-retour.
   */
  applyTruth: (view, timing) => {
    const previous = get().view;
    const rtt = medianRtt(get().rttSamples);
    const now = Date.now();

    let deadline = get().deadline;
    const phaseChanged = previous === null || previous.phase !== view.phase;
    const turnChanged = previous === null || previous.turn !== view.turn;
    const defiChanged = previous === null || previous.defiSeat !== view.defiSeat;
    const countChanged = previous === null || previous.actionCount !== view.actionCount;

    if (timing !== undefined) {
      noteServerNow(timing.serverNow, rtt);
      const served = timing.deadline;
      deadline =
        served === null
          ? null
          : {
              kind: served.kind,
              at: localDeadline(served.at, timing.serverNow, rtt),
              durationMs: served.durationMs,
            };
    } else if (view.phase === 'tap-window') {
      // La fenêtre se rouvre à chaque déclencheur, jamais au milieu.
      if (deadline?.kind !== 'tap' || phaseChanged) {
        const ms = tapWindowMs(primaryTrigger(detectTriggers(view.pile, [], view.options)));
        deadline = { kind: 'tap', at: deadlineFrom(now, ms, rtt ?? 0), durationMs: ms };
      }
    } else if (view.phase === 'pose') {
      if (deadline?.kind !== 'turn' || phaseChanged || turnChanged || countChanged) {
        deadline = { kind: 'turn', at: deadlineFrom(now, TURN_TIMEOUT_MS, rtt ?? 0), durationMs: TURN_TIMEOUT_MS };
      }
    } else if (view.phase === 'defi') {
      if (deadline?.kind !== 'defi' || phaseChanged || defiChanged || countChanged) {
        deadline = { kind: 'defi', at: deadlineFrom(now, DEFI_TIMEOUT_MS, rtt ?? 0), durationMs: DEFI_TIMEOUT_MS };
      }
    } else {
      deadline = null;
    }

    // La scène n'est PAS touchée ici. Elle l'était « quand la file paraissait
    // au repos », déduit de la scène elle-même : entre deux battements d'un
    // même pas, la scène avait l'air au repos alors que la file attendait
    // encore le ramassage. La vérité (avec déjà la carte suivante) se posait,
    // puis le récit rejouait le passé par-dessus : la carte apparaissait,
    // disparaissait, puis revolait (audit table, § 1.3). C'est la file qui
    // sait si elle est au repos, et c'est elle qui recale (`settle`).
    set({
      view,
      deadline,
      triggerSeenAt: view.phase === 'tap-window' ? get().triggerSeenAt : null,
    });
  },

  /**
   * Un battement du récit.
   *
   * C'est ici, et nulle part ailleurs, que l'unique région vive est alimentée.
   * Entendre « paire de dix — Bleu rafle 6 cartes — Rouge pose » dans l'ordre
   * où les choses arrivent à l'écran n'a rien à voir avec entendre les trois
   * phrases empilées au moment où le paquet arrive.
   */
  playBeat: (beat) => {
    const stage = { ...get().stage, ...beat.patch };
    const patch: Partial<StoreState> = { stage };

    if (beat.event !== null) {
      const state = get();
      const sentence = announcementFor(beat.event, state.seat, (s) => nameOfSeat(state, s));
      if (sentence !== null) {
        patch.live = { id: nextId(), text: sentence };
      }
      if (beat.event.type === 'false-slap' && beat.event.seat === state.seat) {
        patch.shakeKey = state.shakeKey + 1;
        patch.tally = {
          ...state.tally,
          falseTaps: state.tally.falseTaps + 1,
          cardsBurned: state.tally.cardsBurned + 1,
        };
      }
      if (beat.event.type === 'pile-won' && beat.event.winner === state.seat) {
        patch.tally = { ...state.tally, pilesWon: state.tally.pilesWon + 1 };
        // La secousse ne servait que la punition : l'écran ne tremblait que
        // sur un faux tap. Rafler un tas — le geste que tout le jeu cherche —
        // ne produisait rien de physique. La main qui s'abat secoue la table
        // des deux côtés, et la victoire la reçoit en premier.
        patch.shakeKey = state.shakeKey + 1;
        // Le tas qu'on raflé : plus long et plus grave que le `win` du tap. Le
        // tap disait « j'ai gagné le duel », celui-ci dit « les cartes sont à
        // moi » — deux moments, deux vibrations.
        haptic('gain');
      }
      if (beat.event.type === 'card-placed') patch.lastCardSeenAt = serverNow();
      if (beat.event.type === 'trigger-revealed') {
        // La carte qui déclenche est lisible depuis qu'elle a commencé à voler
        // (sa face est opaque dès la première image) : c'est le `vu` du tap.
        patch.triggerSeenAt = state.lastCardSeenAt ?? serverNow();
        // Le déclencheur est à l'écran avant que le joueur ne décide de taper :
        // l'alerte vibre avant le geste, pas après. Sur mobile, c'est l'avance
        // qui rend le jeu jouable au pouce.
        haptic('alert');
      }
    }

    set(patch);
  },

  showVerdict: (verdict, rttMs) =>
    set((state) => {
      const tally = { ...state.tally };
      if (verdict.reactionMs !== null && verdict.reactionMs > 0) {
        tally.reactions = [...state.tally.reactions, Math.round(verdict.reactionMs)];
      }
      if (verdict.outcome === 'double') tally.pilesDoubled = state.tally.pilesDoubled + 1;
      // Le verdict passe par l'unique région vive : le badge, lui, est muet.
      const spoken =
        verdict.reactionMs === null
          ? `${verdict.headline}. ${verdict.detail}`
          : `${verdict.headline}, réaction ${String(Math.round(verdict.reactionMs))} millisecondes. ${verdict.detail}`;
      return {
        verdict: { id: nextId(), verdict, rttMs },
        live: { id: nextId(), text: spoken },
        tally,
        shakeKey: verdict.shakes ? state.shakeKey + 1 : state.shakeKey,
      };
    }),

  showTableVerdict: (verdict) => set({ tableVerdict: { id: nextId(), verdict } }),

  /** Le retour local du geste : « c'est parti », et rien d'autre. */
  markPress: () => set((state) => ({ pressKey: state.pressKey + 1 })),

  recordRtt: (rttMs) => set((state) => ({ rttSamples: pushRtt(state.rttSamples, rttMs) })),

  pushNotice: (message, tone = 'info') =>
    set((state) => {
      const last = state.notices[state.notices.length - 1];
      // Un joueur qui s'acharne sur une action interdite ne doit pas noyer
      // l'écran : on ignore la répétition immédiate.
      if (last && last.message === message && Date.now() - last.at < NOTICE_MS) return state;
      const notice: Notice = { id: nextId(), message, tone, at: Date.now() };
      return { notices: [...state.notices, notice].slice(-MAX_NOTICES) };
    }),

  dismissNotice: (id) =>
    set((state) => ({ notices: state.notices.filter((notice) => notice.id !== id) })),

  announce: (text) => set({ live: { id: nextId(), text } }),

  setKicked: (kickedReason) => set({ kickedReason }),

  resetTally: () => set({ tally: EMPTY_TALLY, verdict: null }),

  reset: () =>
    set({
      seat: null,
      // On quitte volontairement : plus de place, et surtout aucune reprise à
      // tenter — sans quoi le garde nous rassiérait à la table qu'on vient de
      // quitter, à la première reconnexion.
      seatLive: false,
      roomCode: null,
      readyStates: [],
      seats: [],
      view: null,
      stage: EMPTY_STAGE,
      verdict: null,
      tableVerdict: null,
      deadline: null,
      kickedReason: null,
      tally: EMPTY_TALLY,
      live: null,
    }),
}));

/* ------------------------------------------------------------------ */
/* La reprise de siège                                                 */
/* ------------------------------------------------------------------ */

/** Ce qu'il faut savoir pour décider d'une reprise. */
export interface ResumeInput {
  /** Le canal est ouvert : sans lui, il n'y a personne à qui demander. */
  readonly connected: boolean;
  /** Le siège est déjà tenu par cette connexion-ci. */
  readonly seatLive: boolean;
  /** Le code lu dans l'adresse. Vide hors d'un lien de table. */
  readonly code: string;
  /** Le pseudo mémorisé. Vide, on n'en invente pas un. */
  readonly name: string;
}

/**
 * Faut-il redemander sa place au serveur ?
 *
 * Le garde ne regarde **pas** si l'on a un siège, mais si ce siège est encore
 * reconnu par la connexion en cours. C'est toute la correction : le serveur
 * indexe les places par connexion et ne fait qu'y marquer l'absence, jeton en
 * main, pendant le délai de grâce du protocole (`RECONNECT_GRACE_MS`, une
 * minute) — après quoi un robot s'y assied.
 * Un client qui se contentait de constater « j'ai un siège » laissait donc
 * filer ce délai sans rien tenter : table figée à l'écran, puis main perdue.
 *
 * Pure, et c'est délibéré : la décision est la partie qui se trompe, la
 * plomberie React autour ne l'est pas.
 */
export function shouldResumeSeat(input: ResumeInput): boolean {
  if (!input.connected) return false;
  // Hors d'un lien de table, il n'y a aucune place à réclamer.
  if (input.code === '') return false;
  if (input.seatLive) return false;
  // Sans pseudo, on montre l'accueil avec le code prérempli plutôt que
  // d'entrer sous un nom inventé.
  return input.name !== '';
}

/* ------------------------------------------------------------------ */
/* Nommer les joueurs                                                  */
/* ------------------------------------------------------------------ */

/**
 * Comment on appelle un siège.
 *
 * Les pseudos viennent du serveur, par l'occupation de `room:state`. Un siège
 * sans nom garde son numéro, doublé partout d'une couleur, d'une initiale et
 * d'un motif, ce qui reste identifiable à huit autour d'un tas.
 */
export function nameOfSeat(state: StoreState, seat: number): string {
  if (seat === state.seat) return state.myName.length > 0 ? state.myName : 'Vous';
  const info = state.seats[seat];
  if (info !== undefined && info.name.length > 0) return info.name;
  if (info?.isBot === true) return `Robot ${String(seat + 1)}`;
  return `Joueur ${String(seat + 1)}`;
}

/** Le nom du siège, lu depuis l'extérieur du magasin. */
export function seatName(seat: number): string {
  return nameOfSeat(useStore.getState(), seat);
}

/* ------------------------------------------------------------------ */
/* L'annonce vocale d'un évènement                                     */
/* ------------------------------------------------------------------ */

/**
 * Ce qu'on énonce pour chaque évènement du moteur.
 *
 * Exhaustive par construction, comme la table des temps de pose : ajouter un
 * évènement au moteur cesse de compiler tant qu'on ne lui a pas donné sa
 * phrase. C'est la contrepartie du bug corrigé ici — les treize évènements du
 * moteur étaient reçus puis jetés, si bien qu'on perdait une carte sans qu'un
 * mot n'apparaisse à l'écran.
 */
export function announcementFor(
  event: GameEvent,
  mySeat: number | null,
  nameOf: (seat: number) => string,
): string | null {
  switch (event.type) {
    case 'card-placed':
      // 150 à 400 fois par partie : l'annoncer noierait tout le reste.
      return null;
    case 'trigger-revealed': {
      const label = triggerLabel([event.trigger]);
      return label === null ? 'Déclencheur — tapez !' : `${label} — tapez !`;
    }
    case 'slap-resolved':
      return `${nameOf(event.winner)} tape le premier.`;
    case 'false-slap':
      return event.seat === mySeat
        ? 'Faux tap : une carte part aux brûlées.'
        : `${nameOf(event.seat)} fait un faux tap.`;
    case 'defi-started':
      return `Défi de ${nameOf(event.challenger)} : ${nameOf(event.defiSeat)} a ${String(event.tries)} essai${event.tries > 1 ? 's' : ''}.`;
    case 'defi-relayed':
      return `Défi relayé vers ${nameOf(event.newChallenger)}, ${String(event.tries)} essai${event.tries > 1 ? 's' : ''}.`;
    case 'defi-failed':
      return `Défi manqué : ${nameOf(event.winner)} ramasse.`;
    case 'pile-won':
      return `${nameOf(event.winner)} rafle ${cardsWord(event.count)}.`;
    case 'slap-in':
      return `${nameOf(event.seat)} revient dans la partie.`;
    case 'player-eliminated':
      return `${nameOf(event.seat)} est éliminé.`;
    case 'game-over':
      return `Partie terminée : ${nameOf(event.winner)} gagne.`;
    case 'turn-passed':
      return null;
  }
}

/** La phrase d'état, pour la région vive au repos. */
export function stateSentence(view: GameView, seat: number): string {
  return phaseSentence(view, seat, (s) => seatName(s));
}
