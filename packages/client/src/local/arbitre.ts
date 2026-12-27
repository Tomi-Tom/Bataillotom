/**
 * L'arbitre d'une partie sur un seul téléphone.
 *
 * Il tient le rôle du serveur, sans réseau : le moteur connaît les règles,
 * l'arbitre tient l'horloge — quand la fenêtre se ferme, quand une carte peut
 * tomber, et surtout **qui a tapé le premier**.
 *
 * Tous les doigts sont sur la même vitre : il n'y a ni latence à compenser ni
 * horloge à recaler. Le seul juge est l'horodatage que le téléphone donne à
 * chaque doigt posé (`event.timeStamp`), pas l'ordre dans lequel la page les
 * apprend. Les frappes d'une même fenêtre sont donc rassemblées un instant
 * (`RASSEMBLER_MS`), puis la plus ancienne gagne ; deux doigts posés au même
 * instant exact sont départagés au sort, comme au serveur.
 *
 * Quatre joueurs penchés sur un petit écran tapent aussi quand il n'est plus
 * temps. Être battu, ou taper juste après la fermeture, ne coûte jamais rien :
 * seule une frappe sans raison brûle une carte (R20, R21).
 *
 * Rien ici ne connaît l'écran, ni l'heure réelle : l'horloge est injectée.
 */

import {
  POSE_MS,
  TEMPO_MIN_MS,
  applyAction,
  createSeededRng,
  detectTriggers,
  displayHold,
  narrate,
  primaryTrigger,
  retourOuvert,
  tapWindowMs,
  type Action,
  type Beat,
  type GameEvent,
  type GameState,
} from '@bataillotom/engine';

/** Le temps de laisser arriver un doigt posé avant, mais annoncé après. */
export const RASSEMBLER_MS = 40;
/** Après une fenêtre refermée sans personne, une frappe en retard ne coûte rien. */
export const GRACE_FERMETURE_MS = 350;
/** Au-delà, une frappe après un tas gagné n'est plus « doublée », juste en retard. */
const DOUBLE_MAX_MS = 1000;

/** L'horloge du téléphone : la même que `event.timeStamp`. */
export interface Horloge {
  maintenant: () => number;
  /** Fait plus tard ; rend de quoi annuler. */
  apres: (ms: number, faire: () => void) => () => void;
}

export type VerdictLocal =
  /** `reaction` : `null` si la paire était déjà à l'écran pendant la pause. */
  | { genre: 'gagne'; reaction: number | null }
  | { genre: 'double'; ecart: number }
  | { genre: 'trop-tard' }
  | { genre: 'faux'; elimine: boolean };

/** Un pas de jeu : ce qui a changé, et comment le raconter. */
export interface Pas {
  readonly etat: GameState;
  readonly events: readonly GameEvent[];
  readonly beats: readonly Beat[];
  /** Durée de la fenêtre qui vient de s'ouvrir, ou `null`. */
  readonly fenetreMs: number | null;
}

export interface Sortie {
  pas: (pas: Pas) => void;
  verdict: (seat: number, verdict: VerdictLocal) => void;
  /** Une fenêtre rouverte entière au retour de la pause. */
  reprise: (etat: GameState, fenetreMs: number | null) => void;
}

export interface Arbitre {
  etat: () => GameState;
  enPause: () => boolean;
  /** Vrai si la carte part, tout de suite ou dès que le tas est calme. */
  poser: (seat: number) => boolean;
  /** `instant` : l'horodatage du doigt. */
  frapper: (seat: number, instant: number) => void;
  pause: () => void;
  reprendre: () => void;
}

/** L'aléa d'un coup, tiré de la graine et du compteur : il survit à un rechargement. */
export function aleaDuCoup(etat: GameState): ReturnType<typeof createSeededRng> {
  let h = etat.actionCount + 1;
  for (const c of etat.seed) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return createSeededRng(h);
}

export function creerArbitre(
  initial: GameState,
  horloge: Horloge,
  sortie: Sortie,
  hasard: () => number = Math.random,
): Arbitre {
  let jeu = initial;
  let pause = true;
  /** Jusqu'à quand le dernier pas se raconte : la pose suivante attend. */
  let recitFin = 0;
  /** L'instant du doigt qui a ouvert la fenêtre en cours. */
  let ouverte = 0;
  /** La fenêtre a été rouverte après une pause : son temps de réflexe ne vaut rien. */
  let rouverte = false;
  let fermer: (() => void) | null = null;
  let frappes: { seat: number; instant: number; sort: number }[] = [];
  let trancher: (() => void) | null = null;
  let enAttente: (() => void) | null = null;
  let secours: (() => void) | null = null;
  let graceFin = 0;
  let gagnante: { instant: number } | null = null;
  const dernierePose = new Map<number, number>();
  const derniereFrappe = new Map<number, number>();

  const annuler = (quoi: (() => void) | null): null => {
    quoi?.();
    return null;
  };

  const dureeFenetre = (): number =>
    POSE_MS + tapWindowMs(primaryTrigger(detectTriggers(jeu.pile, jeu.burned, jeu.options)));

  const ouvrir = (): number => {
    const ms = dureeFenetre();
    ouverte = horloge.maintenant();
    rouverte = false;
    fermer = annuler(fermer);
    fermer = horloge.apres(ms, expirer);
    return ms;
  };

  /** Joue une action et la raconte. `null` si le moteur la refuse. */
  const appliquer = (action: Action, seat?: number): readonly GameEvent[] | null => {
    let step;
    try {
      step = applyAction(jeu, action, aleaDuCoup(jeu), seat);
    } catch {
      return null;
    }
    const beats = narrate(jeu, step.events);
    jeu = step.state;
    const brule = action.type === 'slap' && step.events[0]?.type === 'false-slap';
    // Une carte brûlée ne retient pas le jeu : sinon taper à faux gênerait les autres.
    if (!brule) recitFin = horloge.maintenant() + displayHold(step.events);
    const fenetreMs = jeu.phase === 'tap-window' && !brule ? ouvrir() : null;
    sortie.pas({ etat: jeu, events: step.events, beats, fenetreMs });

    veiller();
    return step.events;
  };

  /** Garde-fou : un tour ne reste jamais à quelqu'un qui n'a rien à poser. */
  const veiller = (): void => {
    secours = annuler(secours);
    if ((jeu.phase === 'pose' || jeu.phase === 'defi') && jeu.hands[jeu.turn]!.length === 0) {
      secours = horloge.apres(recitFin - horloge.maintenant() + 400, () => {
        secours = null;
        appliquer({ type: 'timeout-pose' });
      });
    }
  };

  const expirer = (): void => {
    fermer = null;
    // Un doigt posé à temps attend son jugement : la fermeture passe après lui.
    if (jeu.phase !== 'tap-window' || trancher !== null) return;
    graceFin = horloge.maintenant() + GRACE_FERMETURE_MS;
    appliquer({ type: 'tap-window-expired' });
  };

  /** La fenêtre est rassemblée : la plus ancienne frappe gagne. */
  const arbitrer = (): void => {
    trancher = null;
    const triees = [...frappes].sort((a, b) => a.instant - b.instant || a.sort - b.sort);
    frappes = [];
    for (const candidate of triees) {
      const retard = new Array<number>(jeu.playerCount).fill(0);
      for (const f of triees) retard[f.seat] = Math.max(0, Math.round(f.instant - candidate.instant));
      const debut = ouverte;
      if (appliquer({ type: 'slap', retard }, candidate.seat) === null) continue;
      fermer = annuler(fermer);
      gagnante = { instant: candidate.instant };
      sortie.verdict(candidate.seat, {
        genre: 'gagne',
        reaction: rouverte ? null : Math.max(0, Math.round(candidate.instant - debut)),
      });
      for (const f of triees) {
        if (f !== candidate) sortie.verdict(f.seat, { genre: 'double', ecart: retard[f.seat]! });
      }
      return;
    }
    // Personne n'avait le droit de taper : la fenêtre reprend là où elle en était.
    if (fermer === null) expirer();
  };

  const peutPoser = (seat: number): boolean =>
    !pause && (jeu.phase === 'pose' || jeu.phase === 'defi') && jeu.turn === seat && jeu.hands[seat]!.length > 0;

  return {
    etat: () => jeu,
    enPause: () => pause,

    poser(seat) {
      if (!peutPoser(seat)) return false;
      if (enAttente !== null) return true;
      const maintenant = horloge.maintenant();
      const attente = Math.max(recitFin, (dernierePose.get(seat) ?? -TEMPO_MIN_MS) + TEMPO_MIN_MS) - maintenant;
      const lancer = (): void => {
        enAttente = null;
        if (!peutPoser(seat)) return;
        dernierePose.set(seat, horloge.maintenant());
        gagnante = null;
        appliquer({ type: 'pose' }, seat);
      };
      // Trop tôt, la carte n'est pas perdue : elle part dès que le tas est calme.
      if (attente > 0) enAttente = horloge.apres(attente, lancer);
      else lancer();
      return true;
    },

    frapper(seat, instant) {
      if (pause || jeu.phase === 'over') return;
      const hors = jeu.eliminated[seat] === true;
      if (jeu.phase === 'tap-window') {
        if (hors && !retourOuvert(jeu)) return;
        if (frappes.some((f) => f.seat === seat)) return;
        frappes.push({ seat, instant, sort: hasard() });
        trancher ??= horloge.apres(RASSEMBLER_MS, arbitrer);
        return;
      }
      if (hors) return;

      // Le tas vient d'être emporté : battu, ou simplement en retard. Le moteur
      // ne punit pas non plus (R20) ; on ne lui demande rien, on le dit.
      if (jeu.pile.length === 0 && jeu.burned.length === 0 && jeu.slapWinner !== null) {
        const ecart = gagnante === null ? Infinity : Math.round(instant - gagnante.instant);
        if (seat === jeu.slapWinner) return;
        sortie.verdict(seat, ecart <= DOUBLE_MAX_MS ? { genre: 'double', ecart: Math.max(0, ecart) } : { genre: 'trop-tard' });
        return;
      }
      if (instant < graceFin) {
        sortie.verdict(seat, { genre: 'trop-tard' });
        return;
      }
      // Une main crispée ne brûle pas tout son paquet (R29).
      if (instant - (derniereFrappe.get(seat) ?? -TEMPO_MIN_MS) < TEMPO_MIN_MS) return;
      derniereFrappe.set(seat, instant);
      const events = appliquer({ type: 'slap' }, seat);
      if (events?.some((e) => e.type === 'false-slap')) {
        sortie.verdict(seat, {
          genre: 'faux',
          elimine: events.some((e) => e.type === 'player-eliminated' && e.seat === seat),
        });
      }
    },

    pause() {
      if (pause) return;
      // Un doigt déjà posé est jugé avant l'arrêt : la pause ne vole pas un tas.
      if (trancher !== null) {
        trancher();
        arbitrer();
      }
      pause = true;
      fermer = annuler(fermer);
      enAttente = annuler(enAttente);
      secours = annuler(secours);
    },

    reprendre() {
      if (!pause) return;
      pause = false;
      // La fenêtre interrompue se rouvre entière, pour tout le monde.
      const fenetreMs = jeu.phase === 'tap-window' ? ouvrir() : null;
      rouverte = fenetreMs !== null;
      sortie.reprise(jeu, fenetreMs);
      veiller();
    },
  };
}
