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
 * Fenêtre de grâce d'arbitrage du tap, en millisecondes.
 *
 * Le premier tap **reçu** n'est pas le premier tap **parti** : deux joueurs sur
 * deux réseaux différents n'ont pas le même trajet jusqu'au serveur, et
 * arbitrer sur le premier paquet arrivé revenait à arbitrer sur la latence.
 * Le serveur collecte donc les taps pendant ce court délai, puis désigne le
 * gagnant au plus petit horodatage serveur et publie les écarts RÉELS entre
 * les tappeurs — « tu as perdu de 40 ms » doit être vrai (R19).
 *
 * Le choix de 100 ms tient en deux bornes :
 *
 * - **plancher** : il faut couvrir la dispersion des trajets réseau entre
 *   joueurs d'une même table. En France, entre deux accès grand public, l'écart
 *   d'aller simple dépasse rarement quelques dizaines de millisecondes ; en
 *   dessous de ~80 ms on se remettrait à arbitrer sur le réseau plutôt que sur
 *   le geste.
 * - **plafond** : c'est un délai ajouté à la réponse ressentie par le tappeur.
 *   Au-delà de ~120 ms, l'accusé cesse d'être perçu comme la conséquence
 *   immédiate du geste, et le tas répondrait « mou ».
 *
 * 100 ms est le milieu de cette fourchette, et reste très inférieur à la
 * fenêtre de tap elle-même (1500 ms) : arbitrer plus lentement ne rallonge
 * jamais la partie, seulement le verdict.
 */
export const TAP_ARBITRATION_MS = 100;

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
   * Tape sur le tas. `retard` est ignoré : seul l'horodatage serveur fait foi
   * (R19), le champ ne survit que pour ne pas casser les clients déployés.
   *
   * L'accusé est **retenu le temps de l'arbitrage** ({@link TAP_ARBITRATION_MS})
   * quand le tap tombe dans une fenêtre ouverte : c'est le prix d'un verdict
   * juste. Il rend alors `won`, le `retard` réel sur le gagnant, et `waitedMs`
   * — le temps que le serveur a gardé la réponse, à retrancher de l'aller-retour
   * mesuré au navigateur sous peine de croire le réseau mauvais.
   */
  'game:slap': (
    payload: { retard?: readonly number[] },
    ack: (
      res:
        | { ok: true; won: boolean; retard: number; waitedMs: number }
        | { ok: true }
        | { ok: false; error: string },
    ) => void,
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
