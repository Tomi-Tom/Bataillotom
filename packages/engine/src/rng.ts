/**
 * Générateurs d'aléa.
 *
 * Le moteur n'en fabrique aucun de lui-même : il reçoit un `Rng`. Ces
 * implémentations sont fournies pour le serveur et les tests, et sont
 * volontairement triviales — leur seule qualité requise est d'être rejouables.
 */

import type { Rng } from './types.js';

/**
 * Générateur à graine (mulberry32). Deux appels avec la même graine produisent
 * la même partie, ce qui rend les scénarios longs testables (R151).
 */
export function createSeededRng(seed: number): Rng {
  let state = seed >>> 0;
  return {
    nextInt(maxExclusive: number): number {
      if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
        throw new RangeError(`Borne invalide : ${String(maxExclusive)}`);
      }
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const unit = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      return Math.floor(unit * maxExclusive);
    },
  };
}
