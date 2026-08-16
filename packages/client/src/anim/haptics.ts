/**
 * Les haptiques — la vibration du mobile, et rien d'autre.
 *
 * L'oreille réagit plus vite que l'œil ; le toucher, plus vite encore. Sur un
 * téléphone, le pouce qui tape est déjà sur l'écran : une vibration au moment
 * du geste, puis une seconde au verdict, complète ce que l'œil met du temps à
 * lire. Le `tap` de geste est neutre — il ne juge pas —, le verdict est tranché.
 *
 * Trois garde-fous, et pas un de plus :
 *
 *  - feature-detection : `navigator.vibrate` n'existe pas sur desktop, ni sur
 *    iOS Safari. L'absence est la règle, pas l'exception ;
 *  - `prefers-reduced-motion` : qui coupe l'animation coupe aussi la vibration.
 *    C'est la même préférence, et la secousse d'un faux tap n'est pas une
 *    information que qui que ce soit demande à subir ;
 *  - un seul chemin d'émission, pour qu'aucun composant ne s'envole vers
 *    `navigator` de son côté.
 *
 * Volontairement absents : toute vibration continue, toute vibration de plus
 * de 120 ms. Le mobile vibre pour signaler, pas pour s'amuser.
 */

import { prefersReducedMotion } from './tokens.js';

/** Les cinq moments du jeu qui méritent de vibrer. */
export type HapticName = 'tap' | 'alert' | 'win' | 'false' | 'gain';

/**
 * Les motifs, en millisecondes. Un nombre est une vibration unique ; un tableau
 * alterne vibration et silence. `VibratePattern` accepte les deux.
 */
const PATTERNS: Record<HapticName, VibratePattern> = {
  /** Le geste part. Neutre, bref — il ne dit pas si c'est gagné. */
  tap: 12,
  /** Déclencheur révélé : une alerte, pas une récompense. */
  alert: 18,
  /** Tap gagnant : court et tranchant, deux coups serrés. */
  win: [14, 30, 14],
  /** Faux tap : double secousse sèche, le sentiment d'une erreur. */
  false: [28, 40, 28],
  /** Tas raflé : le paiement du jeu, plus long et plus grave. */
  gain: 60,
};

/** Active la vibration si l'appareil la permet et si le joueur l'accepte. */
export function haptic(name: HapticName): void {
  if (prefersReducedMotion()) return;
  if (typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(PATTERNS[name]);
  } catch {
    // Certains navigateurs lèvent si la page n'est pas focalisée. On l'ignore :
    // une haptique ratée n'est pas une erreur à remonter.
  }
}
