import type { GameEvent } from './types.js';
import type { GameView } from './views.js';

/**
 * Protocole réseau — contrats typés des events échangés entre le client et le
 * serveur via Socket.IO. Ce fichier est de la glue : aucune logique, juste des
 * signatures. Il est testé en intégration par le serveur (Phase 5), pas par des
 * tests unitaires moteur.
 *
 * Conventions :
 * - Events namespacés `room:` (cycle de vie d'une room) / `game:` (coups d'une
 *   partie en cours) — D15 (spec 5.4).
 * - Les actions du joueur (`game:pose`, `game:slap`) reçoivent un ack
 *   synchrone ; les diffusions d'état (`room:state`, `game:event`) sont en push.
 * - `room:rematch` (M3) relance une partie dans la même room sans redescendre
 *   au matchmaking.
 * - `kicked` est émis vers un siège expulsé (timeout répété, triche détectée,
 *   forfait serveur).
 *
 * Les types `Action` et `RoomOptions` ne sont pas re-exportés depuis ici : ils
 * sont déjà exportés par types.ts (et propagés par index.ts). Les re-exporter
 * lèverait TS2308 ("already exported a member named ...").
 */

/** Events client → serveur (actions du joueur et cycle de vie room). */
export type ClientToServerEvents = {
  /**
   * Rejoint une room par code. Le serveur sanitize les options. ack renvoie le
   * code de la room (pour que le créateur seat 0 puisse le partager), le siège
   * attribué + la vue initiale. `roomCode` vide → création (seat 0).
   */
  'room:join': (
    payload: { roomCode: string; options?: unknown },
    ack: (
      res: { ok: true; code: string; seat: number; view: GameView } | { ok: false; error: string },
    ) => void,
  ) => void;
  /** Signale prêt / pas prêt. Démarre la partie quand tous sont prêts. */
  'room:ready': (payload: { ready: boolean }) => void;
  /** Pose la carte du dessus (action du turn). Pas d'ack : le résultat arrive via game:event. */
  'game:pose': () => void;
  /**
   * Tape sur le tas. `retard` est optionnel (le serveur le mesure sinon).
   * ack renvoie immédiatement `won` (si le tappeur a gagné) et `retard` (son
   * retard en ms) pour le ressenti instantané (RetardBadge) avant le
   * `game:event` suivant. Si rien n'a été appliqué (fenêtre pas ouverte, déjà
   * résolu…), le ack reste `ok: true` sans info.
   */
  'game:slap': (
    payload: { retard?: readonly number[] },
    ack: (
      res:
        | { ok: true; won: boolean; retard: number }
        | { ok: true }
        | { ok: false; error: string },
    ) => void,
  ) => void;
  /** Quitte la room volontairement. */
  'room:leave': () => void;
  /** Relance une partie dans la même room (M3). Options optionnelles pour changer de variantes. ack renvoie la nouvelle vue. */
  'room:rematch': (
    payload: { options?: unknown },
    ack: (res: { ok: true; view: GameView } | { ok: false; error: string }) => void,
  ) => void;
};

/** Events serveur → client (diffusion d'état et notifications). */
export type ServerToClientEvents = {
  /**
   * État complet de la room (vue par siège + états prêts). Émis à chaque
   * changement de phase ou de ready. Porte le `code` pour que le créateur
   * (seat 0), qui n'a pas saisi de code, puisse l'afficher et le partager.
   */
  'room:state': (payload: { code: string; view: GameView; ready: boolean[] }) => void;
  /** Événement de jeu + vue à jour (carte posée, tap résolu, défi, etc.). */
  'game:event': (payload: { event: GameEvent; view: GameView }) => void;
  /** Un siège a quitté la room. */
  'room:leave': (payload: { seat: number }) => void;
  /** Ce siège a été expulsé (timeout répété, triche, forfait serveur). Le client affiche la raison. */
  'kicked': (payload: { reason: string }) => void;
  /** Fin de partie : vue finale avec winner. Le client peut proposer rematch. */
  'game:over': (payload: { view: GameView }) => void;
};

/**
 * Résultat d'un tap, renvoyé au client pour afficher le retard instantanément.
 * Aligné sur spec 5.4 : `won` indique si le tappeur a gagné le tas, `retard`
 * est son retard en ms (0 pour le gagnant, >0 pour les retardataires).
 */
export interface SlapResult {
  readonly won: boolean;
  readonly retard: number;
}
