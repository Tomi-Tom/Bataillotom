/**
 * L'horloge du jeu, vue depuis le navigateur.
 *
 * Trois minuteries mènent une partie de bataille corse — la fenêtre de tap, le
 * tour, le défi — et aucune n'était visible. Ce module les rend dessinables.
 *
 * ─── D'où vient l'heure ────────────────────────────────────────────────────
 *
 * Chaque message d'état du serveur porte `serverNow` et l'échéance en cours
 * (`deadline`, avec sa durée pleine) : `serverClock.ts` les ramène dans
 * l'horloge locale à la réception, et c'est ce qui garde un décompte juste
 * après un rechargement. Les durées du jeu (`TURN_TIMEOUT_MS`, `tapWindowMs`…)
 * viennent du moteur (`engine/src/pacing.ts`) : il n'en existe plus de copie
 * ici. Elles ne servent plus qu'au repli, quand un accusé (entrée, revanche)
 * arrive sans horodatage.
 *
 * Ce module garde les calculs purs — temps restant, part écoulée, médiane de
 * l'aller-retour — et les deux crochets qui les rafraîchissent.
 */

import { useEffect, useState } from 'react';

/* ------------------------------------------------------------------ */
/* Seuils d'affichage                                                  */
/* ------------------------------------------------------------------ */

/** Les 400 derniers millisecondes de la fenêtre de tap : l'anneau vire à l'ambre. */
export const RING_URGENT_MS = 400;

/**
 * Sous ce seuil, le tour devient une information de jeu.
 *
 * Et pas avant : un liseré qui se vide pendant huit secondes est un mobile
 * dans le champ de vision, exactement là où l'œil doit rester libre. Rien
 * pendant six secondes, l'alerte sur les deux dernières.
 */
export const TURN_URGENT_MS = 2000;

/* ------------------------------------------------------------------ */
/* Décalage d'horloge                                                  */
/* ------------------------------------------------------------------ */

/**
 * Écart au-delà duquel on réancre l'horloge, en millisecondes.
 *
 * On ne recalcule pas le décalage à chaque message : la latence varie, et un
 * décompte qui sautille d'une demi-seconde en arrière est pire qu'un décompte
 * un peu faux. On ne bouge que si l'écart devient visible — après une veille
 * de la machine, ou un changement d'heure système.
 */
export const CLOCK_RESYNC_MS = 2_000;

/** Décalage à retenir, en millisecondes : `serverNow - clientNow`. */
export function nextClockOffset(
  current: number | null,
  serverNow: number,
  clientNow: number,
): number {
  const observed = serverNow - clientNow;
  if (current === null) return observed;
  return Math.abs(observed - current) > CLOCK_RESYNC_MS ? observed : current;
}

/** Temps restant avant une échéance, en millisecondes, jamais négatif. */
export function remainingMs(
  deadline: number | null,
  offset: number | null,
  clientNow: number,
): number {
  if (deadline === null) return 0;
  return Math.max(0, deadline - (clientNow + (offset ?? 0)));
}

/**
 * Part écoulée d'une échéance, entre `0` et `1`.
 *
 * Sert à dessiner l'anneau qui se vide. Sans durée pleine connue on rend `0` :
 * un anneau absent vaut mieux qu'un anneau qui ment, et dans un jeu de réflexe
 * un anneau qui ment coûte un tas.
 */
export function elapsedRatio(
  deadline: number | null,
  durationMs: number | null,
  offset: number | null,
  clientNow: number,
): number {
  if (deadline === null || durationMs === null || durationMs <= 0) return 0;
  const left = remainingMs(deadline, offset, clientNow);
  return Math.min(1, Math.max(0, 1 - left / durationMs));
}

/**
 * L'échéance d'une phase, estimée à la réception.
 *
 * `anchor` est l'heure locale à laquelle l'évènement a été reçu, `rttMs` le
 * dernier aller-retour connu. On retire la moitié de l'aller-retour : la phase
 * a commencé côté serveur avant que le paquet n'arrive ici.
 *
 * Fonction pure — c'est elle qui décide de tout ce que la barre raconte, donc
 * c'est elle qu'on teste.
 */
export function deadlineFrom(anchor: number, durationMs: number, rttMs: number): number {
  return anchor - Math.max(0, rttMs) / 2 + durationMs;
}

/* ------------------------------------------------------------------ */
/* L'aller-retour, mesuré et affiché — jamais compensé                 */
/* ------------------------------------------------------------------ */

/**
 * Nombre de mesures gardées pour la médiane glissante.
 *
 * Cinq : assez pour qu'un aller-retour aberrant — un ramasse-miettes, une
 * réémission TCP — ne déplace pas le point de latence, assez peu pour qu'un
 * vrai changement de réseau se voie en quinze secondes.
 */
export const RTT_SAMPLES = 5;

/** Ajoute une mesure et rend la fenêtre glissante. Pure. */
export function pushRtt(samples: readonly number[], sample: number): number[] {
  if (!Number.isFinite(sample) || sample < 0) return [...samples];
  return [...samples, sample].slice(-RTT_SAMPLES);
}

/** Médiane des mesures, ou `null` tant qu'on n'a rien mesuré. Pure. */
export function medianRtt(samples: readonly number[]): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? null;
  const low = sorted[middle - 1];
  const high = sorted[middle];
  if (low === undefined || high === undefined) return null;
  return (low + high) / 2;
}

export type PingTone = 'inconnu' | 'bon' | 'moyen' | 'mauvais';

/**
 * La couleur du point de latence.
 *
 * On AFFICHE le réseau, on ne le corrige jamais. Un joueur qui perd avec 38 ms
 * de ping contre 12 sait pourquoi et ne soupçonne pas le jeu ; une
 * compensation rétroactive rendrait l'arbitrage invérifiable et transformerait
 * chaque défaite en accusation. C'est l'horodatage serveur qui fait foi (R19).
 */
export function pingTone(rtt: number | null): PingTone {
  if (rtt === null) return 'inconnu';
  if (rtt < 80) return 'bon';
  if (rtt < 180) return 'moyen';
  return 'mauvais';
}

/* ------------------------------------------------------------------ */
/* Le rafraîchissement                                                 */
/* ------------------------------------------------------------------ */

/** Cadence du décompte affiché en texte : quatre par seconde suffisent. */
const TICK_MS = 250;

/**
 * Temps restant avant `deadline`, rafraîchi tant qu'il en reste.
 *
 * Réservé aux affichages textuels et aux liserés de tour. L'anneau de la
 * fenêtre de tap, lui, ne passe pas par ici : 1500 ms lus quatre fois par
 * seconde donneraient six positions, ce qui n'est pas un anneau qui se vide
 * mais un anneau qui saute. Il tourne en `requestAnimationFrame`.
 */
export function useRemaining(deadline: number | null, offset: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (deadline === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [deadline]);

  return remainingMs(deadline, offset, now);
}

/**
 * Part écoulée d'une échéance, rafraîchie à chaque image.
 *
 * C'est le moteur de l'anneau de fenêtre de tap. On s'arrête dès qu'il n'y a
 * plus d'échéance : une boucle d'images qui tourne sur une table au repos
 * réveille l'onglet pour rien pendant toute la partie.
 */
export function useElapsedRatio(
  deadline: number | null,
  durationMs: number | null,
  offset: number | null,
): number {
  const [ratio, setRatio] = useState(0);

  useEffect(() => {
    if (deadline === null || durationMs === null) {
      setRatio(0);
      return;
    }
    let frame = 0;
    const step = (): void => {
      setRatio(elapsedRatio(deadline, durationMs, offset, Date.now()));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [deadline, durationMs, offset]);

  return ratio;
}
