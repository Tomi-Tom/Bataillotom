/**
 * Le décor du Vestiaire : le carrelage, le tableau tactique, la lumière, le
 * petit matériel posé dessus.
 *
 * Trois couches, du carrelage vers l'œil (rapport « HUD et 3D », B.1) :
 *
 * 1. le tableau, peint une fois (`peinture.ts`) et repeint seulement quand la
 *    fenêtre change de taille ou que le tas change de place ;
 * 2. la lumière — cuite au palier bas (en demi-résolution) et moyen ; relue
 *    par un shader au palier haut (`table-gl.ts`, chargé à la demande), avec
 *    la vapeur des douches qui dérive ;
 * 3. le matériel (feutre, chrono, marqueur, sifflet), en SVG, qui rebondit
 *    quand un gant s'abat (`rebondirDecor`) — sauf au palier bas, où il reste
 *    posé, et en mouvement réduit.
 *
 * Il vit sous tous les écrans, à la racine : du salon à la table, le tableau
 * ne bouge pas d'un pixel, seule la feuille de match s'en va. Il ne connaît
 * pas la partie : l'écran publie la boîte du tas et le siège actif
 * (`scene.ts`). Il ne capte aucun clic.
 */

import { useEffect, useRef, useSyncExternalStore } from 'react';

import { useQualite, type Palier } from '../lib/qualite/index.js';
import { estTelephone } from '../lib/telephone.js';
import { Chrono, Feutre, Marqueur, Sifflet } from '../vestiaire/objets.js';
import { calque, cuireLumiere, LUMIERE, peindre, soleil, type Geometrie } from './peinture.js';
import { abonnerScene, lireScene, type Point, type Rect } from './scene.js';
import type { TableGl } from './table-gl.js';

/** La géométrie du tableau pour la fenêtre et le tas du moment. */
export function geometrie(W: number, H: number, tas: Rect | null, telephone = false): Geometrie {
  const mob = W < 640 || telephone;
  const k = mob ? 0.7 : Math.max(0.6, Math.min(1.3, H / 1080));
  const mx = mob ? 6 : Math.max(14, W * 0.028);
  const my = mob ? 6 : Math.max(10, H * 0.022);
  const tableau = { x: mx, y: my, w: W - mx * 2, h: H - my * 2 };
  // Le centre du terrain est au milieu de la largeur : la table est
  // symétrique, et le salon (sans tas) trace le même terrain.
  const centre = { x: telephone && tas ? tas.x + tas.w / 2 : W / 2, y: tas ? tas.y + tas.h / 2 : H * 0.44 };
  // Le rond central entoure le tas, éventail compris, sans toucher les
  // sièges. Tiré de la hauteur du tas, qui ne change pas d'une carte à l'autre.
  const rayon = tas ? tas.h * 0.6 : Math.min(W, H) * 0.25;
  return { W, H, mob, k, tableau, centre, rayon, terrain: true, lampe: { x: W * 0.36, y: H * 0.42 } };
}

function cle(G: Geometrie, palier: Palier): string {
  return [G.W, G.H, Math.round(G.centre.x), Math.round(G.centre.y), Math.round(G.rayon), palier].join(':');
}

/** Le matériel qui rebondit, enregistré par le décor monté. */
let objets: HTMLElement | null = null;

/**
 * Le tableau encaisse une claque : chaque objet saute un peu, de travers.
 * Sans effet au palier bas et en mouvement réduit.
 */
export function rebondirDecor(force: number): void {
  const racine = document.documentElement;
  if (objets === null || racine.dataset.palier === 'bas' || racine.dataset.mouvement === 'reduit') return;
  let k = 0;
  for (const el of objets.children) {
    if (!(el instanceof HTMLElement) || typeof el.animate !== 'function') continue;
    const r = ((k * 37) % 11) - 5;
    k += 1;
    el.animate(
      [
        { transform: 'translate(0, 0) rotate(0deg)' },
        { transform: `translate(0, ${String(-10 * force)}px) rotate(${String(r * force)}deg)`, offset: 0.3 },
        { transform: 'translate(0, 0) rotate(0deg)' },
      ],
      { duration: 320, easing: 'cubic-bezier(.3,1.6,.5,1)', composite: 'add' },
    );
  }
}

export function Decor() {
  const { palier, mouvement } = useQualite();
  const scene = useSyncExternalStore(abonnerScene, lireScene, lireScene);
  const tex = useRef<HTMLCanvasElement>(null);
  const glCanvas = useRef<HTMLCanvasElement>(null);
  const objetsRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<TableGl | null>(null);
  const geo = useRef<Geometrie | null>(null);
  const cuite = useRef('');
  const lumiere = useRef({
    lampe: { x: 0, y: 0, z: LUMIERE.hauteur },
    siege: { x: 0, y: 0 },
    pointeur: null as Point | null,
    sale: true,
  });
  const etat = useRef({ mouvement, actif: scene.actif });
  etat.current = { mouvement, actif: scene.actif };

  useEffect(() => {
    objets = objetsRef.current;
    return () => {
      objets = null;
    };
  }, []);

  // La cuisson : à chaque changement de taille, de tas ou de palier.
  useEffect(() => {
    let annule = false;
    let minuterie: ReturnType<typeof setTimeout> | null = null;
    const cuire = async () => {
      const G = geometrie(window.innerWidth, window.innerHeight, lireScene().tas, estTelephone());
      document.documentElement.style.setProperty('--k', G.k.toFixed(3));
      const k = cle(G, palier);
      if (k === cuite.current) return;
      geo.current = G;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const echelle = palier === 'bas' ? 0.5 : dpr;
      const [A, a] = calque(G.W, G.H, echelle);
      let cartes: { h: HTMLCanvasElement; s: HTMLCanvasElement } | null = null;
      let h: CanvasRenderingContext2D | null = null;
      let s: CanvasRenderingContext2D | null = null;
      if (palier === 'haut') {
        const [Hc, hx] = calque(G.W, G.H, echelle);
        const [Sc, sx] = calque(G.W, G.H, echelle);
        cartes = { h: Hc, s: Sc };
        h = hx;
        s = sx;
      }
      // Les consignes sont au feutre : on attend la police, sinon le canvas
      // les écrit dans la police de secours, une fois pour toutes.
      await Promise.all([document.fonts?.load('40px "Permanent Marker"'), document.fonts?.ready]).catch(
        () => undefined,
      );
      if (annule) return;
      await peindre({ a, h, s }, G);
      if (annule) return;
      cuite.current = k;
      const L = lumiere.current;
      L.lampe.x = G.lampe.x;
      L.lampe.y = G.lampe.y;
      if (palier === 'haut' && cartes) {
        soleil(a, G, 0.85);
        if (!glRef.current && glCanvas.current) {
          const { creerTableGl } = await import('./table-gl.js');
          if (annule) return;
          glRef.current = creerTableGl(glCanvas.current);
        }
        if (glRef.current) {
          glRef.current.charger({ a: A, h: cartes.h, s: cartes.s }, G.W, G.H);
          L.sale = true;
          document.documentElement.dataset.decor = 'gl';
          return;
        }
      }
      // Paliers bas et moyen (ou pas de WebGL) : la lumière est cuite.
      cuireLumiere(a, G);
      const c = tex.current;
      if (!c) return;
      c.width = A.width;
      c.height = A.height;
      c.getContext('2d')?.drawImage(A, 0, 0);
      document.documentElement.dataset.decor = 'cuit';
    };
    const planifier = (ms: number) => {
      if (minuterie !== null) clearTimeout(minuterie);
      // Sans canvas 2D (jsdom, navigateur très ancien), le fond uni suffit.
      minuterie = setTimeout(() => void cuire().catch(() => undefined), ms);
    };
    planifier(0);
    const surTaille = () => planifier(180);
    window.addEventListener('resize', surTaille);
    let tas = lireScene().tas;
    const desabonner = abonnerScene(() => {
      // Le siège actif ne repeint rien : seul le tas déplace le terrain.
      if (lireScene().tas === tas) return;
      tas = lireScene().tas;
      planifier(120);
    });
    return () => {
      annule = true;
      if (minuterie !== null) clearTimeout(minuterie);
      window.removeEventListener('resize', surTaille);
      desabonner();
      cuite.current = '';
    };
  }, [palier]);

  // Le pointeur : le tube le suit un peu, au palier haut et à la souris.
  useEffect(() => {
    if (palier !== 'haut') return;
    const fin = window.matchMedia?.('(pointer: fine)').matches ?? false;
    if (!fin) return;
    const surMouvement = (e: PointerEvent) => {
      lumiere.current.pointeur = { x: e.clientX, y: e.clientY };
    };
    const surSortie = () => {
      lumiere.current.pointeur = null;
    };
    window.addEventListener('pointermove', surMouvement, { passive: true });
    document.addEventListener('pointerleave', surSortie);
    return () => {
      window.removeEventListener('pointermove', surMouvement);
      document.removeEventListener('pointerleave', surSortie);
      lumiere.current.pointeur = null;
    };
  }, [palier]);

  // La boucle : seulement au palier haut, et ne redessine que si une lumière
  // bouge. Le tube grésille à peine ; il ne tremble jamais.
  useEffect(() => {
    if (palier !== 'haut') return;
    let id = 0;
    const t0 = performance.now();
    const pas = (now: number) => {
      id = requestAnimationFrame(pas);
      const G = geo.current;
      const L = lumiere.current;
      if (!G) return;
      const { mouvement: mv, actif } = etat.current;
      const immobile = mv === 'reduit';
      const t = (now - t0) / 1000;
      const base = G.lampe;
      const cible = L.pointeur
        ? { x: base.x + (L.pointeur.x - base.x) * 0.5, y: base.y + (L.pointeur.y - base.y) * 0.5 }
        : { x: base.x + (immobile ? 0 : Math.sin(t * 0.3) * 30), y: base.y };
      const kk = immobile ? 1 : 0.2;
      const nx = L.lampe.x + (cible.x - L.lampe.x) * kk;
      const ny = L.lampe.y + (cible.y - L.lampe.y) * kk;
      const siegeCible = actif ?? G.centre;
      const sx = L.siege.x + (siegeCible.x - L.siege.x) * (immobile ? 1 : 0.08);
      const sy = L.siege.y + (siegeCible.y - L.siege.y) * (immobile ? 1 : 0.08);
      const bouge =
        Math.abs(nx - L.lampe.x) + Math.abs(ny - L.lampe.y) + Math.abs(sx - L.siege.x) + Math.abs(sy - L.siege.y) > 0.3;
      L.lampe.x = nx;
      L.lampe.y = ny;
      L.siege.x = sx;
      L.siege.y = sy;
      if (bouge || L.sale) {
        glRef.current?.dessiner(L.lampe, L.siege);
        L.sale = false;
      }
    };
    id = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(id);
  }, [palier]);

  useEffect(() => () => glRef.current?.liberer(), []);

  return (
    <div className="decor" aria-hidden="true">
      <canvas ref={tex} className="decor__tex" />
      <canvas ref={glCanvas} className="decor__gl" />
      <div className="decor__vapeur">
        <i />
        <i />
        <i />
      </div>
      <div ref={objetsRef} className="decor__objets">
        <span className="decor__objet decor__objet--feutre">
          <Feutre />
        </span>
        <span className="decor__objet decor__objet--marqueur">
          <Marqueur />
        </span>
        <span className="decor__objet decor__objet--chrono">
          <Chrono />
        </span>
        <span className="decor__objet decor__objet--sifflet">
          <Sifflet />
        </span>
      </div>
    </div>
  );
}
