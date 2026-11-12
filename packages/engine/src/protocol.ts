import type { GameEvent } from './types.js';
import type { GameView } from './views.js';
import type { Beat } from './pacing.js';

/**
 * Protocole réseau — contrat typé des events échangés entre le client et le
 * serveur via Socket.IO. Ce fichier est de la glue : aucune logique, juste des
 * signatures. Il vit dans le moteur parce que c'est le seul paquet que le
 * client et le serveur partagent déjà : le contrat existe ainsi en un seul
 * exemplaire, et rien ne peut diverger entre les deux bouts du fil.
 *
 * Conventions :
 * - Events namespacés `room:` (cycle de vie d'une table) / `game:` (coups d'une
 *   partie en cours) — D15 (spec 5.4).
 * - Les actions du joueur (`room:join`, `game:slap`, `room:rematch`…) reçoivent
 *   un ack ; les diffusions d'état (`room:state`, `game:event`) sont en push.
 * - `kicked` est émis vers un siège expulsé (triche détectée, forfait serveur).
 *
 * Trois ajouts par rapport à la première version, tous rendus nécessaires par
 * ce que le client ne pouvait pas faire sans eux :
 *
 * 1. un **jeton de reprise** rendu au `room:join` (§ {@link RECONNECT_GRACE_MS}) :
 *    sans lui, un rechargement de page perdait le siège définitivement ;
 * 2. **`serverNow` et les échéances** dans chaque charge utile d'état : sans
 *    elles, le client devait deviner la fin de la fenêtre de tap — dans un jeu
 *    où cette fenêtre EST l'interface ;
 * 3. l'**occupation par siège** et les **pseudos** ({@link SeatInfo}) : sans
 *    eux, tout le monde s'appelait « Joueur N » et le salon inventait un
 *    adversaire fantôme quand on était seul.
 *
 * Les types `Action` et `RoomOptions` ne sont pas re-exportés depuis ici : ils
 * sont déjà exportés par types.ts (et propagés par index.ts). Les re-exporter
 * lèverait TS2308 ("already exported a member named ...").
 */

/* ------------------------------------------------------------------ */
/* Les chemins du fil                                                  */
/* ------------------------------------------------------------------ */

/** Chemin du canal Socket.IO en hébergement classique. */
export const SOCKET_PATH_STANDALONE = '/socket.io';

/**
 * Chemin du canal Socket.IO en hébergement par fonctions (Vercel).
 *
 * La plateforme ne route vers la fonction que les requêtes adressées à sa
 * propre route : le canal doit vivre dessous, sinon rien n'arrive. La valeur
 * est imposée par l'emplacement du fichier `api/socket.ts`.
 */
export const SOCKET_PATH_FUNCTIONS = '/api/socket';

/**
 * Chemin du canal WebSocket natif.
 *
 * Une constante, et jamais une variable d'environnement : le chemin de ce
 * canal a déjà été écrasé une fois par un réglage de `vercel.json`, et la
 * production est tombée. La règle qui en sort tient en une phrase — **une
 * adresse séparée signifie canal natif, et son chemin est le sien**. Distinct
 * de celui de Socket.IO pour que les deux transports cohabitent le temps de la
 * bascule.
 */
export const CHANNEL_PATH = '/ws';

/**
 * Chemin effectif du canal Socket.IO, déduit de l'environnement.
 *
 * `SOCKET_PATH` reste un échappatoire explicite, mais il ne concerne que
 * Socket.IO : il n'a aucune prise sur {@link CHANNEL_PATH}.
 */
export function socketPathFor(env: {
  SOCKET_PATH?: string | undefined;
  VERCEL?: string | undefined;
}): string {
  const forced = env.SOCKET_PATH;
  if (typeof forced === 'string' && forced.length > 0) return forced;
  return env.VERCEL ? SOCKET_PATH_FUNCTIONS : SOCKET_PATH_STANDALONE;
}

/**
 * L'adresse WebSocket d'un salon natif, chemin compris.
 *
 * Le navigateur exige un schéma WebSocket : `https` devient `wss`. Et le
 * chemin est **réécrit**, jamais concaténé — ce qu'on donne en réglage est un
 * hôte, pas une route, et l'y laisser choisir son chemin est exactement ce qui
 * avait cassé la production.
 */
export function channelUrlFrom(base: string): string {
  const trimmed = base.trim();
  const split = trimmed.indexOf('://');
  const scheme = split === -1 ? '' : trimmed.slice(0, split).toLowerCase();
  const rest = split === -1 ? trimmed : trimmed.slice(split + 3);

  // Tout ce qui suit l'hôte est jeté : c'est le cœur de la garde. On ne
  // concatène pas, on **remplace** — laisser le réglage choisir sa route est
  // exactement ce qui avait cassé la production.
  const host = rest.split(/[/?#]/)[0] ?? '';

  // On ne rétrograde jamais : une adresse déjà chiffrée le reste. Ne tester
  // que `https` ferait tomber un `wss://` en clair, et un jeu qui se joue au
  // doigt n'a aucune raison de laisser ses taps à découvert.
  const secure = scheme === 'https' || scheme === 'wss';
  return `${secure ? 'wss' : 'ws'}://${host}${CHANNEL_PATH}`;
}

/**
 * Réponse d'un accusé, telle qu'elle traverse le canal natif.
 *
 * Les accusés de ce jeu portent leurs champs à plat : `game:slap` rend `won`,
 * `retard` et `waitedMs`, `room:join` rend `code`, `seat`, `view` et `token`.
 * Le cadrage n'a donc à connaître que le discriminant et le motif d'un refus.
 */
export type ChannelAck =
  | ({ readonly ok: true } & Record<string, unknown>)
  | { readonly ok: false; readonly error: string };

/* ------------------------------------------------------------------ */
/* Constantes partagées                                                */
/* ------------------------------------------------------------------ */

/** Une table compte de deux à huit places (R1). */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

/** Au-delà, un panneau de siège déborde ; le serveur tronque sans se plaindre. */
export const MAX_NAME_LENGTH = 14;

/**
 * Délai pendant lequel un siège absent reste réclamable par son jeton.
 *
 * Une minute couvre un rechargement de page, un passage de wifi à 4G et un
 * tunnel de métro, sans immobiliser une place pour le reste de la soirée. Au
 * delà, la place est tenue par un robot jusqu'à la fin de la partie : la table
 * ne s'arrête pas parce que quelqu'un a fermé son ordinateur.
 */
export const RECONNECT_GRACE_MS = 60_000;

/**
 * Grâce de fin de fenêtre, en millisecondes.
 *
 * Un tap parti juste avant l'échéance arrive après elle. Le serveur garde
 * donc la fenêtre ouverte ce délai de plus, mais n'y accepte que les taps
 * dont l'heure déclarée ({@link SlapPayload.at}) tombe avant l'échéance
 * publiée — les autres sont « trop tard », sans carte brûlée.
 */
export const TAP_ARBITRATION_MS = 100;

/* ------------------------------------------------------------------ */
/* Équité de la claque                                                 */
/* ------------------------------------------------------------------ */

/**
 * Arbitrage compensé (R33).
 *
 * Le serveur ne classe plus les taps à l'heure de réception — c'était classer
 * sur la latence : un joueur en 4G perdait 13 % des claques qu'il avait
 * gagnées du doigt. Chaque tap est classé sur un **score** : le temps de
 * réaction du joueur, depuis l'apparition de la carte chez lui.
 *
 * - le client mesure, dans l'horloge du serveur ({@link ClockSync}), l'instant
 *   où la carte est devenue lisible (`vu`) et celui du doigt (`at`) ;
 * - le serveur observe `écoulé = réception − ouverture` ; ce qui sépare écoulé
 *   et réaction déclarée (`at − vu`) est le réseau et l'affichage ;
 * - ce surcoût n'est crédité que jusqu'à une **allocation** : aller-retour
 *   mesuré + vol de la carte + 60 ms, plafonnée à {@link TAP_MAX_OVERHEAD_MS} ;
 * - score = max({@link TAP_MIN_REACTION_MS}, écoulé − surcoût crédité).
 *
 * Garde-fou : un tricheur qui ment sur `vu` et `at` ne gagne au plus que la
 * différence entre son vrai surcoût et l'allocation, jamais plus de
 * {@link TAP_MAX_OVERHEAD_MS}, et ne descend jamais sous
 * {@link TAP_MIN_REACTION_MS}. Un tap sans horodatage (ancien client) reçoit
 * l'allocation de son siège, comme un client honnête.
 *
 * À score égal, le gagnant est tiré au sort : le plus petit siège (l'hôte)
 * ne gagne plus toutes les égalités.
 */
export const TAP_MIN_REACTION_MS = 100;
export const TAP_MAX_OVERHEAD_MS = 300;
/** Aller-retour supposé d'un siège qui n'a encore rien mesuré. */
export const TAP_DEFAULT_RTT_MS = 120;
/** Part de l'allocation réservée à l'affichage, au-delà du vol de la carte. */
export const TAP_DISPLAY_SLACK_MS = 60;

/** Ce que porte un tap. Tout est facultatif : un ancien client n'envoie rien. */
export interface SlapPayload {
  /** Heure du doigt sur le tas, dans l'horloge du serveur (estimée par le client). */
  readonly at?: number;
  /** Heure où la carte du déclencheur est devenue lisible, horloge du serveur. */
  readonly vu?: number;
  /** Ignoré, gardé pour les clients déployés. */
  readonly retard?: readonly number[];
}

/**
 * Issue d'un tap, telle que le serveur l'a tranchée.
 *
 * - `gagne` : le tas est à lui ;
 * - `double` : il a tapé dans la fenêtre, quelqu'un a été plus rapide ;
 * - `trop-tard` : le tas était déjà pris, ou la fenêtre close ; rien de perdu ;
 * - `faux-tap` : pas de déclencheur ; une carte brûlée (ou l'élimination) ;
 * - `ignore` : tap répété avalé par l'anti-rafale, rien ne se passe ;
 * - `refuse` : un éliminé sans retour en tapant possible.
 */
export type TapOutcome = 'gagne' | 'double' | 'trop-tard' | 'faux-tap' | 'ignore' | 'refuse';

/** Accusé d'un tap. */
export interface SlapAckResult {
  readonly ok: true;
  readonly outcome: TapOutcome;
  /** Raccourci de `outcome === 'gagne'`, gardé pour les clients déployés. */
  readonly won: boolean;
  /** Écart au gagnant en ms (0 pour le gagnant). */
  readonly retard: number;
  /** Temps pendant lequel le serveur a retenu la réponse. */
  readonly waitedMs: number;
  /** Une carte de ce joueur a été brûlée. */
  readonly brule: boolean;
  /** Le score retenu (réaction compensée), quand le tap a été arbitré. */
  readonly reactionMs: number | null;
}

/** Un tappeur, dans le verdict diffusé à toute la table. */
export interface VerdictTap {
  readonly seat: number;
  readonly outcome: TapOutcome;
  /** Réaction compensée retenue par l'arbitre. */
  readonly reactionMs: number;
  /** Écart au gagnant (0 pour lui). */
  readonly ecartMs: number;
}

/**
 * Verdict officiel, diffusé à toute la table (`game:verdict`) : le client ne
 * devine plus rien.
 */
export type TapVerdict =
  | {
      readonly kind: 'claque';
      readonly winner: number;
      /** Cartes ramassées (tas + brûlées). */
      readonly count: number;
      /** Tous les tappeurs de la fenêtre, du plus rapide au plus lent. */
      readonly taps: readonly VerdictTap[];
    }
  | { readonly kind: 'faux-tap'; readonly seat: number; readonly brule: boolean; readonly elimine: boolean }
  | { readonly kind: 'trop-tard'; readonly seat: number; readonly ecartMs: number };

/**
 * Synchronisation d'horloge (`clock:sync`) et battement de cœur.
 *
 * Le client envoie `c` (son horloge) et `r` (son dernier aller-retour mesuré) ;
 * le serveur rend `s`, son horloge. Le client en tire
 * `rtt = maintenant − c` et `décalage = s − (c + rtt / 2)`, garde l'échantillon
 * au plus petit aller-retour, et estime l'heure du serveur par
 * `Date.now() + décalage`. Toutes les {@link HEARTBEAT_INTERVAL_MS} ; sans
 * réponse pendant {@link HEARTBEAT_TIMEOUT_MS}, la liaison est perdue.
 */
export interface ClockSync {
  readonly c: number;
  readonly r?: number;
}

export const HEARTBEAT_INTERVAL_MS = 2_000;
export const HEARTBEAT_TIMEOUT_MS = 5_000;

/** Niveau d'un robot serveur : uniquement son temps de réaction. */
export type BotLevel = 'debonnaire' | 'correct' | 'sale';

/* ------------------------------------------------------------------ */
/* Temps                                                               */
/* ------------------------------------------------------------------ */

/** Ce qu'une échéance fait attendre. */
export type DeadlineKind = 'tap' | 'turn' | 'defi';

/**
 * L'échéance en cours, dans l'horloge du serveur.
 *
 * Une bataille corse n'a jamais qu'un compte à rebours armé à la fois — la
 * fenêtre de tap (R30), la pose d'office (R28) ou le défi (R31) — d'où une
 * échéance étiquetée plutôt qu'un tableau par siège : `kind` dit laquelle des
 * trois court, `at` quand elle tombe, `durationMs` sa durée pleine pour
 * dessiner un anneau qui se vide.
 *
 * `at` est à comparer à {@link StatePayload.serverNow}, jamais au `Date.now()`
 * du navigateur : l'arbitrage du temps appartient au serveur seul (R19), et la
 * machine du joueur peut être décalée de plusieurs minutes.
 */
export interface Deadline {
  readonly kind: DeadlineKind;
  readonly at: number;
  readonly durationMs: number;
}

/**
 * Le socle temporel de toute charge utile d'état.
 *
 * Il accompagne aussi bien `room:state` que `game:event` : le client réancre
 * son horloge à chaque message reçu, sans jamais avoir à deviner combien de
 * temps le paquet a mis à venir.
 */
export interface StatePayload {
  /** Horloge du serveur au moment de l'émission. */
  readonly serverNow: number;
  /** Échéance armée, ou `null` quand rien n'est attendu de personne. */
  readonly deadline: Deadline | null;
}

/* ------------------------------------------------------------------ */
/* Les sièges                                                          */
/* ------------------------------------------------------------------ */

/**
 * Ce que la table sait d'un siège, et qui peut être diffusé à tous.
 *
 * Le jeton de reprise, lui, ne sort jamais : il n'est rendu qu'à son
 * propriétaire, dans l'accusé de `room:join`.
 */
export interface SeatInfo {
  readonly seat: number;
  /** Pseudo choisi au join, ou nom du robot. Tronqué à {@link MAX_NAME_LENGTH}. */
  readonly name: string;
  /** Faux pour une place libre : c'est ce qui manquait pour ne pas inventer d'adversaire. */
  readonly occupied: boolean;
  readonly ready: boolean;
  /** Faux pendant une absence — le siège est gardé, pas tenu. */
  readonly connected: boolean;
  /** Robot installé volontairement à cette place. */
  readonly isBot: boolean;
  /** Robot qui joue temporairement à la place d'un humain parti. */
  readonly standIn: boolean;
  /**
   * Horodatage serveur de fin du délai de reprise, `null` si le joueur est là.
   * Le client s'en sert pour afficher le décompte d'absence.
   */
  readonly disconnectedUntil: number | null;
}

/* ------------------------------------------------------------------ */
/* Client → serveur                                                    */
/* ------------------------------------------------------------------ */

export type ClientToServerEvents = {
  /**
   * Rejoint une table par code, ou la crée si `roomCode` est vide (seat 0).
   *
   * `token` est le secret rendu par un précédent join sur cette table : s'il
   * correspond à un siège, il le reprend — **y compris en pleine partie**,
   * c'est tout l'objet de la reconnexion. Sans jeton valide, on ne peut entrer
   * qu'au salon.
   *
   * L'accusé rend le code (le créateur ne l'a pas saisi), le siège attribué,
   * la vue initiale et le jeton à conserver.
   */
  'room:join': (
    payload: { roomCode: string; options?: unknown; name?: string; token?: string },
    ack: (
      res:
        | { ok: true; code: string; seat: number; view: GameView; token: string }
        | { ok: false; error: string },
    ) => void,
  ) => void;
  /** Signale prêt / pas prêt. Démarre la partie quand tous sont prêts. */
  'room:ready': (payload: { ready: boolean }) => void;
  /** Pose la carte du dessus. Pas d'ack : le résultat arrive via game:event. */
  'game:pose': () => void;
  /**
   * Tape sur le tas, avec l'heure du doigt et celle de l'apparition de la
   * carte ({@link SlapPayload}) pour l'arbitrage compensé.
   *
   * L'accusé est **retenu le temps de l'arbitrage** quand le tap tombe dans
   * une fenêtre ouverte. Il rend l'issue officielle (`outcome`), l'écart au
   * gagnant, si une carte a été brûlée, et `waitedMs` — le temps que le
   * serveur a gardé la réponse, à retrancher de l'aller-retour mesuré.
   */
  'game:slap': (
    payload: SlapPayload,
    ack: (res: SlapAckResult | { ok: true } | { ok: false; error: string }) => void,
  ) => void;
  /** Horloge et battement de cœur (voir {@link ClockSync}). */
  'clock:sync': (
    payload: ClockSync,
    ack: (res: { ok: true; c: number; s: number } | { ok: false; error: string }) => void,
  ) => void;
  /** Quitte la table volontairement (le jeton est oublié : pas de reprise). */
  'room:leave': () => void;
  /** Relance une partie dans la même table (M3, R27). */
  'room:rematch': (
    payload: { options?: unknown },
    ack: (res: { ok: true; view: GameView } | { ok: false; error: string }) => void,
  ) => void;
  /**
   * Installe un robot serveur à la première place libre.
   *
   * Un robot du serveur vit dans la table, pas dans un onglet : il survit à la
   * fermeture du navigateur qui l'a demandé, et ne consomme pas de connexion.
   */
  'room:add-bot': (
    payload: { level?: BotLevel },
    ack: (res: { ok: true; seat: number } | { ok: false; error: string }) => void,
  ) => void;
  /** Retire un robot installé au salon. */
  'room:remove-bot': (
    payload: { seat: number },
    ack: (res: { ok: true } | { ok: false; error: string }) => void,
  ) => void;
};

/* ------------------------------------------------------------------ */
/* Serveur → client                                                    */
/* ------------------------------------------------------------------ */

export type ServerToClientEvents = {
  /**
   * État complet de la table : vue du destinataire, occupation par siège,
   * temps du serveur.
   *
   * Émis à chaque changement de salon (join, leave, prêt, robot) **et à chaque
   * pas de partie sans évènement** — démarrage et revanche notamment, qui
   * n'en produisent aucun et ne parvenaient donc à personne.
   *
   * `seat` est le siège du destinataire : ce message est envoyé socket par
   * socket, et c'est ce qui permet à un client de connaître sa place après une
   * reprise ou un recalage des sièges au salon.
   */
  'room:state': (
    payload: StatePayload & {
      code: string;
      seat: number;
      view: GameView;
      /** Conservé pour compatibilité — même information que `seats[i].ready`. */
      ready: boolean[];
      seats: readonly SeatInfo[];
      reconnectGraceMs: number;
    },
  ) => void;
  /**
   * Évènement de jeu + vue à jour (carte posée, tap résolu, défi…).
   *
   * Un pas de jeu en produit plusieurs, émis d'un trait. `view` est l'état
   * FINAL du pas ; `beat` dit où se place cet évènement dans le récit
   * (`atMs`, `holdMs` depuis la réception du premier) et ce que montre la
   * table à ce moment-là (`pile`, `burnedCount`, `handCounts`). Le client
   * raconte le pas en suivant les `beat`, et n'applique `view` qu'à la fin.
   */
  'game:event': (payload: StatePayload & { event: GameEvent; view: GameView; beat?: Beat }) => void;
  /** Un siège a quitté la table. */
  'room:leave': (payload: { seat: number }) => void;
  /** Ce siège a été expulsé. Le client affiche la raison. */
  'kicked': (payload: { reason: string }) => void;
  /** Fin de partie : vue finale avec winner. Le client peut proposer revanche. */
  'game:over': (payload: StatePayload & { view: GameView }) => void;
  /**
   * Message court adressé à un siège ou à la table.
   *
   * Sert à ce qui n'a pas d'accusé pour se plaindre : une pose avalée par le
   * tempo (R29), une absence, un robot qui prend le relais. Sans lui, ces
   * refus étaient parfaitement muets.
   */
  'notice': (payload: { message: string; tone: 'info' | 'error' }) => void;
  /** Verdict officiel d'une claque, d'un faux tap ou d'un tap trop tardif. */
  'game:verdict': (payload: { verdict: TapVerdict; serverNow: number }) => void;
};

/**
 * Résultat d'un tap, renvoyé au client pour afficher le retard.
 * `won` indique si le tappeur a gagné le tas, `retard` son écart RÉEL au
 * gagnant en millisecondes (0 pour le gagnant lui-même).
 */
export interface SlapResult {
  readonly won: boolean;
  readonly retard: number;
}
