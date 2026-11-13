/**
 * La sonde de temps d'image, et la surveillance en cours de partie.
 *
 * C'est le seul signal qui compte vraiment : ce que *notre* rendu coûte sur
 * *cet* appareil. Tout ici est pur — des durées d'image en entrée, une
 * décision en sortie — pour être testé sans navigateur.
 */

import { descendre, type Palier } from './paliers.js';

/** Centile `p` (0..1) d'une série, par rang le plus proche. */
export function centile(valeurs: readonly number[], p: number): number {
  if (valeurs.length === 0) return 0;
  const tri = [...valeurs].sort((a, b) => a - b);
  const rang = Math.min(tri.length - 1, Math.max(0, Math.ceil(p * tri.length) - 1));
  return tri[rang]!;
}

/**
 * La fréquence de l'écran, d'après les intervalles d'image au repos.
 *
 * La médiane résiste aux images perdues ; on l'arrondit à la fréquence
 * courante la plus proche (60, 75, 90, 120, 144 Hz).
 */
export function frequence(deltas: readonly number[]): number {
  const utiles = deltas.filter((d) => d > 2 && d < 100);
  if (utiles.length === 0) return 60;
  const hz = 1000 / centile(utiles, 0.5);
  const connues = [60, 75, 90, 120, 144];
  return connues.reduce((best, f) => (Math.abs(f - hz) < Math.abs(best - hz) ? f : best), 60);
}

/** Nombre d'images de la sonde de démarrage (~1,5 s à 60 Hz). */
export const IMAGES_SONDE = 90;
/** Images ignorées au début : la mise en route n'est pas le régime. */
const IMAGES_CHAUFFE = 10;

/**
 * Verdict de la sonde de démarrage.
 *
 * On vise 60 images par seconde même sur un écran à 120 Hz : le budget est
 * celui de 60 Hz au plus. Au-delà de 1,8 budget (≈ 30 ms), on saute un palier.
 */
export function verdictSonde(deltas: readonly number[], hz: number, palier: Palier): Palier {
  const utiles = deltas.slice(IMAGES_CHAUFFE).filter((d) => d > 0 && d < 100);
  if (utiles.length < 20) return palier;
  const p90 = centile(utiles, 0.9);
  const budget = 1000 / Math.min(hz, 60);
  if (p90 > budget * 1.8) return descendre(descendre(palier));
  if (p90 > budget * 1.25) return descendre(palier);
  return palier;
}

/** Ce que la surveillance demande, image après image. */
export type Decision = 'descendre' | 'monter' | null;

export interface OptionsSurveillance {
  /** Images par fenêtre (~2 s à 60 Hz). */
  fenetre?: number;
  /** Au-dessus de ce p90 (ms), la fenêtre est mauvaise. */
  seuilLent?: number;
  /** Sous ce p90 (ms), la fenêtre est bonne. */
  seuilFluide?: number;
  /** Mauvaises fenêtres de suite avant de descendre. */
  mauvaisesAvantDescente?: number;
  /** Bonnes fenêtres de suite avant de remonter. */
  bonnesAvantRemontee?: number;
  /** Remontées permises par session. */
  remonteesMax?: number;
}

/**
 * La surveillance en cours de partie, avec hystérésis.
 *
 * Descend d'un palier après deux fenêtres de suite dont le p90 dépasse 20 ms ;
 * remonte d'un palier après dix secondes fluides, une seule fois par session
 * — un palier qui oscille se voit plus qu'un palier un peu bas.
 */
export class Surveillance {
  private fenetre: number[] = [];
  private mauvaises = 0;
  private bonnes = 0;
  private remontees = 0;
  private readonly o: Required<OptionsSurveillance>;

  constructor(options: OptionsSurveillance = {}) {
    this.o = {
      fenetre: 120,
      seuilLent: 20,
      seuilFluide: 12,
      mauvaisesAvantDescente: 2,
      bonnesAvantRemontee: 5,
      remonteesMax: 1,
      ...options,
    };
  }

  /**
   * Une durée d'image. `peutMonter` dit si une remontée a un sens (pas déjà
   * au palier haut, pas de choix imposé par le joueur).
   */
  image(dt: number, peutDescendre: boolean, peutMonter: boolean): Decision {
    // Onglet caché, pause du ramasse-miettes, alerte modale : pas du rendu.
    if (!(dt > 0) || dt > 100) return null;
    this.fenetre.push(dt);
    if (this.fenetre.length < this.o.fenetre) return null;
    const p90 = centile(this.fenetre, 0.9);
    this.fenetre = [];
    if (p90 > this.o.seuilLent) {
      this.mauvaises += 1;
      this.bonnes = 0;
    } else if (p90 < this.o.seuilFluide) {
      this.bonnes += 1;
      this.mauvaises = 0;
    } else {
      this.mauvaises = 0;
      this.bonnes = 0;
    }
    if (this.mauvaises >= this.o.mauvaisesAvantDescente && peutDescendre) {
      this.mauvaises = 0;
      return 'descendre';
    }
    if (
      this.bonnes >= this.o.bonnesAvantRemontee &&
      peutMonter &&
      this.remontees < this.o.remonteesMax
    ) {
      this.bonnes = 0;
      this.remontees += 1;
      return 'monter';
    }
    return null;
  }

  /** Après un changement de palier, on repart d'une page blanche. */
  oublier(): void {
    this.fenetre = [];
    this.mauvaises = 0;
    this.bonnes = 0;
  }
}
