/**
 * Ce que la table dit au décor : où est posé le tas, qui a la main.
 *
 * Le décor (carrelage, tableau tactique, lumière) vit sous tous les écrans et
 * ne connaît pas la partie. L'écran de jeu — et le salon, qui pose la feuille
 * de match au même endroit — lui publient deux choses, en coordonnées de
 * fenêtre : la boîte du tas, autour de laquelle le rond central est tracé, et
 * le siège actif, vers lequel glisse la seconde lumière.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Scene {
  /** La boîte du tas ; `null` hors de la table (accueil). */
  tas: Rect | null;
  /** Le siège qui a la main ; `null` quand personne ne l'a. */
  actif: Point | null;
}

let scene: Scene = { tas: null, actif: null };
const abonnes = new Set<() => void>();

export function lireScene(): Scene {
  return scene;
}

function proche(a: Rect | Point | null, b: Rect | Point | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ra = a as Partial<Rect>;
  const rb = b as Partial<Rect>;
  return (
    Math.abs(a.x - b.x) < 1 &&
    Math.abs(a.y - b.y) < 1 &&
    Math.abs((ra.w ?? 0) - (rb.w ?? 0)) < 1 &&
    Math.abs((ra.h ?? 0) - (rb.h ?? 0)) < 1
  );
}

export function publierScene(partiel: Partial<Scene>): void {
  const suivante = { ...scene, ...partiel };
  if (proche(suivante.tas, scene.tas) && proche(suivante.actif, scene.actif)) return;
  scene = suivante;
  for (const f of abonnes) f();
}

export function abonnerScene(f: () => void): () => void {
  abonnes.add(f);
  return () => abonnes.delete(f);
}
