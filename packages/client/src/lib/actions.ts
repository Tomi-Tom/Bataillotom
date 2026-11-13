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

import type { RoomOptions, BotLevel } from '@bataillotom/engine';

import { detectTriggers } from '@bataillotom/engine';

import { haptic } from '../anim/haptics.js';
import { geste as sonDuGeste } from '../audio/bruitages.js';
import { sonDeMonVerdict } from '../audio/declencheurs.js';
import { forgetToken, loadToken, recordReaction, saveName, saveToken } from './identity.js';
import { display } from './display.js';
import { goHome, goToTable } from './router.js';
import { emitSlap, request, send, type SlapAck } from './socket.js';
import { pressFeedback } from './pressFeedback.js';
import { serverNow } from './serverClock.js';
import { useStore } from './store.js';
import { alreadyResolved, verdictFromAck, type TapSnapshot } from './table.js';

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
    request('room:join', { roomCode: '', name: name.trim(), options }),
  );
  if (acked === undefined) return undefined;
  useStore.getState().recordRtt(acked.rttMs);
  const { code, seat, view } = acked.result;
  // Le jeton secret rendu par le serveur : c'est lui qui rouvre la place après
  // un rechargement, pendant le délai de reprise.
  saveToken(code, acked.result.token ?? code);
  useStore.getState().setSeat(seat, code);
  display.settle(view);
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
    display.settle(view);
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

/** Installe un robot au premier siège libre. Le serveur le tient, pas nous. */
export async function addBot(level: BotLevel): Promise<number | undefined> {
  try {
    const acked = await request('room:add-bot', { level });
    return acked.result.seat;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Robot refusé';
    useStore.getState().pushNotice(message, 'error');
    return undefined;
  }
}

/** Retire un robot. Sans effet sur un siège humain : le serveur refuse. */
export async function removeBot(seat: number): Promise<void> {
  try {
    await request('room:remove-bot', { seat });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Retrait refusé';
    useStore.getState().pushNotice(message, 'error');
  }
}

/**
 * Poser. Le son ne part pas d'ici : il tombe quand la carte touche le tas,
 * au récit, comme celui des adversaires (`audio/declencheurs.ts`).
 */
export function pose(): void {
  send('game:pose');
}

export const rematch = () =>
  runOnce(async () => {
    const acked = await request('room:rematch', {});
    useStore.getState().recordRtt(acked.rttMs);
    useStore.getState().resetTally();
    display.settle(acked.result.view);
  });

export function leaveTable(): void {
  const code = useStore.getState().roomCode;
  send('room:leave');
  if (code !== null) forgetToken(code);
  // Le récit en cours raconte une table qu'on quitte : il ne doit pas
  // continuer à écrire la scène après la remise à zéro.
  display.clear();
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
 *   3. le retour local : l'enfoncement du tas, l'onde, le son de la main. Il ne dit
 *      rien du résultat, il dit « ton geste est parti ».
 *
 * L'intervalle entre 3 et l'arrivée de l'accusé EST la latence du joueur,
 * rendue physique. C'est là toute la différence entre sentir sa latence et la
 * subir.
 */
export function slap(): void {
  // L'heure du doigt et celle de la carte, dans l'horloge du serveur : c'est
  // sur elles que le serveur arbitre (R33), plus sur l'arrivée du paquet. Deux
  // lectures d'horloge, rien de plus, avant que le paquet parte.
  const at = serverNow();
  const vu = useStore.getState().triggerSeenAt;
  emitSlap(vu === null ? { at } : { at, vu }, onSlapAck);
  // Le retour du geste, peint à l'image suivante, sans attendre React, et
  // entendu tout de suite : le son de la main part dans ce gestionnaire même,
  // sur un tampon déjà décodé. Il ne dit rien du verdict.
  pressFeedback();
  sonDuGeste();

  const state = useStore.getState();
  const view = state.view;
  if (view === null) return;

  const kinds =
    view.phase === 'tap-window' ? detectTriggers(view.pile, [], view.options) : [];
  const deadline = state.deadline;
  const openedAt =
    deadline !== null && deadline.kind === 'tap' ? deadline.at - deadline.durationMs : null;

  burnedSinceSlap = false;
  pending = {
    phase: view.phase,
    armed: kinds.length > 0,
    resolved: alreadyResolved(view, kinds),
    reactionMs: openedAt === null ? null : Math.max(0, Date.now() - openedAt),
  };

  // Le geste part : la vibration est neutre, elle ne juge pas. Le verdict, lui,
  // aura sa propre secousse — c'est elle qui dit gagné ou faux tap.
  haptic('tap');
}

/** Ce que le joueur voyait au moment du dernier tap, en attente de l'accusé. */
let pending: TapSnapshot | null = null;

/**
 * Une de mes cartes a brûlé depuis le dernier tap. Un ancien serveur ne le
 * dit pas dans l'accusé, mais son `false-slap` arrive avant lui.
 */
let burnedSinceSlap = false;

/** Appelé à la réception d'un `false-slap` (le canal vérité, pas la file). */
export function noteFalseSlap(seat: number): void {
  if (seat === useStore.getState().seat) burnedSinceSlap = true;
}

function onSlapAck(ack: SlapAck | null, rttMs: number): void {
  const store = useStore.getState();
  store.recordRtt(rttMs);

  // Consommé une seule fois : un second accusé — celui d'un tap plus ancien
  // revenu en retard — ne réécrit pas un verdict plus récent.
  const snapshot = pending;
  pending = null;
  if (snapshot === null) return;

  // Le verdict vient du serveur ; il n'est deviné qu'avec un ancien serveur
  // qui se tait (audit des règles, n° 10).
  const verdict = verdictFromAck(snapshot, ack, burnedSinceSlap);
  if (verdict === null) return;
  store.showVerdict(verdict, rttMs);

  if (verdict.outcome === 'gagne') {
    sonDeMonVerdict('gagne', store.seat, store.stage.pile.length, performance.now());
    if (verdict.reactionMs !== null) recordReaction(verdict.reactionMs);
    haptic('win');
  } else if (verdict.burns) {
    sonDeMonVerdict('brule', store.seat, store.stage.pile.length, performance.now());
    haptic('false');
  }
}
