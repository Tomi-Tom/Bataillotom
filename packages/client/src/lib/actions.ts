/**
 * Les actions du joueur : le seul endroit du client qui parle au serveur.
 *
 * Aucune émission brute ne subsiste ailleurs. Tout passe par `request()` —
 * accusé promisifié, expiration à huit secondes, refus remonté au joueur — ou
 * par `send()` pour les trois évènements du protocole qui n'ont pas d'accusé.
 *
 * Une seule exception, et elle est le sujet du jeu : `slap`. Elle a son propre
 * chemin, plus court, décrit plus bas.
 */

import type { RoomOptions } from '@bataillotom/engine';

import { detectTriggers } from '@bataillotom/engine';

import { play } from '../anim/sound.js';
import { forgetToken, loadToken, recordReaction, saveName, saveToken } from './identity.js';
import { goHome, goToTable } from './router.js';
import { emitSlap, request, send } from './socket.js';
import { useStore } from './store.js';
import { alreadyResolved, tapVerdict, type TapSnapshot } from './table.js';

/**
 * Une seule action de salon à la fois.
 *
 * Sans ce garde-fou, un double clic — ou la touche Entrée maintenue — part
 * deux fois, et la seconde revient en refus. Le verrou porte une échéance
 * plutôt qu'un simple drapeau : un drapeau resté bloqué interdirait de jouer
 * pour le reste de la partie, sans rien dire.
 *
 * Il ne couvre JAMAIS `slap`. Voir plus bas.
 */
const ACTION_LOCK_MS = 8_000;
let busyUntil = 0;

function notify(error: unknown): void {
  const message = error instanceof Error ? error.message : 'Action impossible';
  useStore.getState().pushNotice(message, 'error');
}

/** Exécute une action et signale l'échec au joueur sans casser l'interface. */
async function run<T>(task: () => Promise<T>): Promise<T | undefined> {
  try {
    return await task();
  } catch (error) {
    notify(error);
    return undefined;
  }
}

/** Comme `run`, mais ignore l'appel si une action est déjà en vol. */
async function runOnce<T>(task: () => Promise<T>): Promise<T | undefined> {
  if (Date.now() < busyUntil) return undefined;
  busyUntil = Date.now() + ACTION_LOCK_MS;
  try {
    return await run(task);
  } finally {
    busyUntil = 0;
  }
}

/* ------------------------------------------------------------------ */
/* La table                                                            */
/* ------------------------------------------------------------------ */

export async function createTable(
  name: string,
  options: RoomOptions,
): Promise<string | undefined> {
  saveName(name);
  useStore.getState().setMyName(name.trim());
  const acked = await runOnce(() =>
    request('room:join', { roomCode: '', options }),
  );
  if (acked === undefined) return undefined;
  useStore.getState().recordRtt(acked.rttMs);
  const { code, seat, view } = acked.result;
  // Le jeton secret rendu par le serveur : c'est lui qui rouvre la place après
  // un rechargement, pendant le délai de reprise.
  saveToken(code, acked.result.token ?? code);
  useStore.getState().setSeat(seat, code);
  useStore.getState().applyTruth(view);
  goToTable(code);
  return code;
}

export async function joinTable(code: string, name: string): Promise<string | undefined> {
  const normalized = code.trim().toUpperCase();
  if (normalized.length === 0) {
    useStore.getState().setJoinError('Entrez le code de la table.');
    return undefined;
  }
  saveName(name);
  useStore.getState().setMyName(name.trim());
  try {
    // Le jeton connu pour cette table est présenté d'emblée : c'est la seule
    // porte ouverte quand la partie a déjà commencé.
    const acked = await request('room:join', {
      roomCode: normalized,
      name: name.trim(),
      token: loadToken(normalized),
    });
    useStore.getState().recordRtt(acked.rttMs);
    const { code: confirmed, seat, view } = acked.result;
    saveToken(confirmed, acked.result.token ?? confirmed);
    useStore.getState().setSeat(seat, confirmed);
    useStore.getState().applyTruth(view);
    goToTable(confirmed);
    return confirmed;
  } catch (error) {
    // Le refus s'affiche. Avant ce travail, rejoindre « ZZZZ » ne produisait
    // rien du tout à l'écran : le joueur cliquait et croyait le serveur mort.
    const message = error instanceof Error ? error.message : 'Impossible de rejoindre';
    useStore.getState().setJoinError(message);
    useStore.getState().pushNotice(message, 'error');
    return undefined;
  }
}

export function setReady(ready: boolean): void {
  send('room:ready', { ready });
}

/**
 * Redemander l'état au serveur.
 *
 * Le protocole n'a **aucun évènement de resynchronisation**. Le seul message
 * client qui provoque un `room:state` est `room:ready` — on s'en sert donc
 * comme d'un ping d'état. Deux bugs serveur le rendent indispensable :
 *
 *  1. au démarrage, `broadcastStep(room, { events: [] })` n'émet rien, parce
 *     que la diffusion vit dans `for (const event of step.events)` : personne
 *     ne reçoit sa main, et la table restait figée sur « la partie va
 *     démarrer… » jusqu'à ce qu'un minuteur pose une carte d'office ;
 *  2. après une revanche, seul le demandeur reçoit la nouvelle vue (par son
 *     accusé) ; les autres restent sur l'écran de fin.
 *
 * Ce rappel est sans effet de bord : `setReady` repose un booléen déjà posé,
 * et `startIfReady` rend `null` dès que la partie a commencé. Il n'est envoyé
 * que si le joueur s'est **déjà** déclaré prêt, pour ne jamais lancer une
 * partie à sa place.
 *
 * Le correctif propre est d'une ligne côté serveur : émettre la vue même quand
 * la liste d'évènements est vide.
 */
export function resync(): void {
  const state = useStore.getState();
  const seat = state.seat;
  if (seat === null) return;
  const alreadyReady = state.readyStates[seat] === true;
  const playing = state.view !== null && state.view.handCounts.length > 0;
  if (!alreadyReady && !playing) return;
  send('room:ready', { ready: true });
}

export function pose(): void {
  send('game:pose');
  play('place');
}

export const rematch = () =>
  runOnce(async () => {
    const acked = await request('room:rematch', {});
    useStore.getState().recordRtt(acked.rttMs);
    useStore.getState().resetTally();
    useStore.getState().applyTruth(acked.result.view);
  });

export function leaveTable(): void {
  const code = useStore.getState().roomCode;
  send('room:leave');
  if (code !== null) forgetToken(code);
  useStore.getState().reset();
  goHome();
}

/* ------------------------------------------------------------------ */
/* Le tap                                                              */
/* ------------------------------------------------------------------ */

/**
 * Taper.
 *
 * L'ordre des instructions **est** la fonctionnalité :
 *
 *   1. `emitSlap` — le paquet part. Première instruction, sans condition,
 *      sans verrou, sans lecture de la file d'affichage. Aucun `if` ne
 *      s'intercale, y compris « est-ce que la fenêtre est ouverte ? » : c'est
 *      le serveur qui arbitre (R19), et un client qui filtre lui-même
 *      s'interdirait de brûler une carte quand la règle le veut (R21).
 *   2. l'instantané de ce que le joueur voyait — nécessaire au verdict.
 *   3. le retour local : l'enfoncement du tas, l'onde, le clic. Il ne dit
 *      rien du résultat, il dit « ton geste est parti ».
 *
 * L'intervalle entre 3 et l'arrivée de l'accusé EST la latence du joueur,
 * rendue physique. C'est là toute la différence entre sentir sa latence et la
 * subir.
 */
export function slap(): void {
  emitSlap(onSlapAck);

  const state = useStore.getState();
  const view = state.view;
  if (view === null) return;

  const kinds =
    view.phase === 'tap-window' ? detectTriggers(view.pile, [], view.options) : [];
  const deadline = state.deadline;
  const openedAt =
    deadline !== null && deadline.kind === 'tap' ? deadline.at - deadline.durationMs : null;

  pending = {
    phase: view.phase,
    armed: kinds.length > 0,
    resolved: alreadyResolved(view, kinds),
    reactionMs: openedAt === null ? null : Math.max(0, Date.now() - openedAt),
  };

  state.markPress();
  play('tap');
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(12);
  }
}

/** Ce que le joueur voyait au moment du dernier tap, en attente de l'accusé. */
let pending: TapSnapshot | null = null;

function onSlapAck(res: { won: boolean; retard: number } | null, rttMs: number): void {
  const store = useStore.getState();
  store.recordRtt(rttMs);

  // Consommé une seule fois : un second accusé — celui d'un tap plus ancien
  // revenu en retard — ne réécrit pas un verdict plus récent.
  const snapshot = pending;
  pending = null;
  if (snapshot === null) return;

  const verdict = tapVerdict(snapshot, res);
  store.showVerdict(verdict, rttMs);

  if (verdict.outcome === 'gagne') {
    play('win');
    if (verdict.reactionMs !== null) recordReaction(verdict.reactionMs);
  } else if (verdict.burns) {
    play('burn');
  }
}
