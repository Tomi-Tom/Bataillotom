/**
 * Le terrain, posé à plat.
 *
 * Il est toujours dessiné debout. Un téléphone à plat ne sait plus où est le
 * haut et bascule tout seul : quand il passe en largeur, le terrain tourne en
 * sens inverse, et chacun garde sa place devant lui.
 */

import { useSyncExternalStore } from 'react';

export interface Cadre {
  /** Largeur et hauteur du terrain debout, en pixels. */
  largeur: number;
  hauteur: number;
  /** Rotation du terrain à l'écran, en degrés. */
  angle: 0 | 90 | -90;
}

export function calculerCadre(largeurVue: number, hauteurVue: number, orientation: number): Cadre {
  if (largeurVue <= hauteurVue) return { largeur: largeurVue, hauteur: hauteurVue, angle: 0 };
  return { largeur: hauteurVue, hauteur: largeurVue, angle: orientation === 270 ? 90 : -90 };
}

let dernier: Cadre = { largeur: 390, hauteur: 664, angle: 0 };

function lire(): Cadre {
  if (typeof window === 'undefined') return dernier;
  const orientation = window.screen?.orientation?.angle ?? 0;
  const c = calculerCadre(window.innerWidth, window.innerHeight, orientation);
  if (c.largeur !== dernier.largeur || c.hauteur !== dernier.hauteur || c.angle !== dernier.angle) dernier = c;
  return dernier;
}

function suivre(prevenir: () => void): () => void {
  window.addEventListener('resize', prevenir);
  return () => window.removeEventListener('resize', prevenir);
}

export function useCadre(): Cadre {
  return useSyncExternalStore(suivre, lire, lire);
}

/** Les places, dans le sens des aiguilles d'une montre : le tour fait le tour du téléphone. */
export function placeDe(seat: number, joueurs: number): { zone: 'a' | 'b' | 'c' | 'd'; enFace: boolean } {
  const zones = joueurs === 2 ? (['a', 'b'] as const) : joueurs === 3 ? (['a', 'b', 'c'] as const) : (['a', 'b', 'c', 'd'] as const);
  const zone = zones[seat] ?? 'a';
  return { zone, enFace: zone === 'b' || zone === 'c' };
}

/** Un déplacement de l'écran, ramené dans le repère du terrain tourné. */
export function versCadre(x: number, y: number, angle: number): { x: number; y: number } {
  const a = (-angle * Math.PI) / 180;
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
}
