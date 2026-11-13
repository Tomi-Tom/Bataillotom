/**
 * La claque : le gant de gardien qui s'abat sur le tas.
 *
 * Il part du siège de celui qui a gagné la claque, tombe en 90 ms, pèse
 * 140 ms, se relève en 120 ms. À l'impact, la table tremble (6 px, ×1,6 pour
 * un gros tas), les cartes du dessus sautent, le matériel du tableau rebondit,
 * des mottes de terre et des brins de gazon giclent, et le gant laisse son
 * empreinte sur le feutre.
 *
 * Le gant ne joue que sur une claque **gagnée** et sur un **faux tap** (gant
 * court, carton jaune) — jamais sur les taps « trop tard » des autres : le
 * rapport de la DA comptait 400 poses par partie, un gant à chacune aurait
 * noyé la table.
 *
 * Le gant ne retarde rien. Il écoute le récit déjà joué par la file (via le
 * magasin, en lecture seule) : la claque est racontée par le battement
 * `slap-resolved`, que la file tient 200 ms avant le ramassage. Le gant tombe
 * pendant ces 200 ms ; quand le tas s'envole, il se relève.
 *
 * Tout est préparé à l'avance : un gant par siège (son SVG posé une fois), et
 * une réserve d'éclats créée au montage. Au moment de l'impact, on ne crée
 * aucun nœud : on anime ceux qui existent (rapport de la DA : images de 33 à
 * 83 ms quand 56 éclats naissaient dans l'image de la claque).
 */

import { useEffect, useRef } from 'react';

import { PACE } from '@bataillotom/engine';

import { prefersReducedMotion, seatOf } from '../anim/tokens.js';
import { rebondirDecor } from '../decor/Decor.js';
import type { Box } from '../lib/flight.js';
import type { Stage } from '../lib/queue.js';
import { useStore, type StoreState } from '../lib/store.js';
import { EMPREINTE_SVG, gantSvg } from '../vestiaire/objets.js';

/** Éclats par palier (rapport « HUD et 3D », §B : 6 / 24 / 56). */
const ECLATS = { bas: 6, moyen: 24, haut: 56 } as const;
const RESERVE = 64;

interface ClaqueProps {
  seatRect: (seat: number) => Box | null;
  pileRect: () => Box | null;
  /** La racine de la table : c'est elle qui tremble. */
  tableRef: React.RefObject<HTMLElement | null>;
}

/**
 * Reconnaît le battement `slap-resolved` dans le magasin, sans y toucher.
 *
 * C'est le seul battement qui annonce une phrase (`live` change) en laissant
 * le tas armé intact : mêmes cartes, même liseré, rien de brûlé, rien de
 * ramassé, et un gagnant désigné. Les autres annonces changent toutes l'un de
 * ces champs (révélation, faux tap, défi, ramassage, retour, élimination).
 */
export function slapResolvedIn(prev: StoreState, next: StoreState): number | null {
  if (next.live === prev.live || next.live === null) return null;
  const a = prev.stage;
  const b = next.stage;
  if (a === b || a.armed.length === 0 || b.armed !== a.armed) return null;
  if (b.pile !== a.pile || b.capture !== a.capture || b.burn !== a.burn) return null;
  if (b.slapIn !== a.slapIn || b.eliminated !== a.eliminated || b.defi !== a.defi) return null;
  return b.lastWinner;
}

function palier(): keyof typeof ECLATS {
  const p = document.documentElement.dataset.palier;
  return p === 'bas' || p === 'haut' ? p : 'moyen';
}

function reduit(): boolean {
  return prefersReducedMotion() || document.documentElement.dataset.mouvement === 'reduit';
}

/** Un petit hasard stable, pour que deux claques ne se ressemblent pas tout à fait. */
function graine(n: number): number {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function Claque({ seatRect, pileRect, tableRef }: ClaqueProps) {
  const couche = useRef<HTMLDivElement | null>(null);
  const gants = useRef(new Map<number, HTMLDivElement>());
  const eclats = useRef<HTMLSpanElement[]>([]);
  const empreinte = useRef<HTMLDivElement | null>(null);
  const tirage = useRef(1);

  // La réserve d'éclats, créée une fois.
  useEffect(() => {
    const root = couche.current;
    if (root === null) return;
    const liste: HTMLSpanElement[] = [];
    for (let k = 0; k < RESERVE; k++) {
      const e = document.createElement('span');
      e.className = k % 3 === 0 ? 'eclat eclat--terre' : 'eclat eclat--gazon';
      root.append(e);
      liste.push(e);
    }
    eclats.current = liste;
    return () => {
      for (const e of liste) e.remove();
    };
  }, []);

  /** Le gant d'un siège, préparé à la première claque de ce siège et gardé. */
  const gantDe = (seat: number): HTMLDivElement | null => {
    const root = couche.current;
    if (root === null) return null;
    let g = gants.current.get(seat);
    if (g === undefined) {
      g = document.createElement('div');
      g.className = 'gant';
      g.innerHTML = gantSvg(seatOf(seat).color);
      root.append(g);
      gants.current.set(seat, g);
    }
    return g;
  };

  // Préparer les gants des sièges présents dès le montage : aucun SVG à
  // construire au moment de la claque.
  useEffect(() => {
    const n = useStore.getState().view?.playerCount ?? 0;
    for (let s = 0; s < n; s++) gantDe(s);
  }, []);

  useEffect(() => {
    const abattre = (seat: number, force: number, court: boolean): void => {
      const pile = pileRect();
      const from = seatRect(seat);
      const g = gantDe(seat);
      if (pile === null || from === null || g === null || typeof g.animate !== 'function') return;
      const px = pile.left + pile.width / 2;
      const py = pile.top + pile.height / 2;
      let vx = from.left + from.width / 2 - px;
      let vy = from.top + from.height / 2 - py;
      const L = Math.hypot(vx, vy) || 1;
      vx /= L;
      vy /= L;
      const ang = (Math.atan2(vy, vx) * 180) / Math.PI - 90;
      // Le gant fait à peu près deux largeurs de carte.
      const largeur = Math.max(110, Math.min(360, pile.height * 0.62));
      const ex = px + vx * largeur * 0.1;
      const ey = py + vy * largeur * 0.1;
      g.style.width = `${String(largeur)}px`;
      g.style.left = `${String(ex)}px`;
      g.style.top = `${String(ey)}px`;
      const fin = `rotate(${ang.toFixed(1)}deg) scale(1)`;
      const tombe = court ? 80 : 90;
      const pese = court ? 90 : 140;
      const leve = 120;

      if (reduit()) {
        // Mouvement réduit : le gant apparaît en place et s'efface.
        g.animate([{ opacity: 0, transform: fin }, { opacity: 1, transform: fin, offset: 0.2 }, { opacity: 1, transform: fin, offset: 0.7 }, { opacity: 0, transform: fin }], {
          duration: 420,
        });
        return;
      }

      const depart = `translate(${String(vx * largeur)}px, ${String(vy * largeur)}px) rotate(${(ang + 8).toFixed(1)}deg) scale(1.35)`;
      const releve = `translate(${String(vx * largeur * 0.3)}px, ${String(vy * largeur * 0.3)}px) rotate(${(ang - 4).toFixed(1)}deg) scale(1.12)`;
      const total = tombe + pese + leve;
      // La table n'est pas « calme » tant qu'un gant est en l'air : le palier
      // automatique attend (voir `main.tsx`).
      const racine = couche.current;
      if (racine !== null) {
        racine.dataset.actif = '';
        setTimeout(() => delete racine.dataset.actif, total + 400);
      }
      g.animate(
        [
          { opacity: 0, transform: depart, easing: 'cubic-bezier(.55,0,1,.6)' },
          { opacity: 1, transform: fin, offset: tombe / total },
          { opacity: 1, transform: fin, offset: (tombe + pese) / total, easing: 'ease-in' },
          { opacity: 0, transform: releve },
        ],
        { duration: total },
      );
      setTimeout(() => impact(ex, ey, ang, force, largeur), tombe);
    };

    const impact = (x: number, y: number, ang: number, force: number, largeur: number): void => {
      // La table tremble : le tableau et tout ce qui est posé dessus.
      const a = 6 * force;
      const secousse: Keyframe[] = [
        { transform: 'translate(0, 0)' },
        { transform: `translate(${String(a * 0.4)}px, ${String(a)}px)` },
        { transform: `translate(${String(-a * 0.5)}px, ${String(-a * 0.6)}px)` },
        { transform: `translate(${String(a * 0.3)}px, ${String(a * 0.35)}px)` },
        { transform: 'translate(0, 0)' },
      ];
      const duree = 220 + 60 * force;
      tableRef.current?.animate?.(secousse, { duration: duree, easing: 'ease-out' });
      document.querySelector<HTMLElement>('.decor')?.animate?.(secousse, { duration: duree, easing: 'ease-out' });

      // Les cartes du dessus sautent, chacune de son côté.
      document.querySelectorAll<HTMLElement>('.pile__slot, .pile__buried').forEach((c, k) => {
        if (typeof c.animate !== 'function') return;
        c.animate(
          [
            { transform: 'translate(0, 0) rotate(0deg)' },
            {
              transform: `translate(${((graine(k + 5) - 0.5) * 10 * force).toFixed(1)}px, ${((graine(k + 9) - 0.5) * 8 * force - 6).toFixed(1)}px) rotate(${((graine(k) - 0.5) * 6 * force).toFixed(1)}deg)`,
              offset: 0.35,
            },
            { transform: 'translate(0, 0) rotate(0deg)' },
          ],
          { duration: 240, easing: 'ease-out', composite: 'add' },
        );
      });

      rebondirDecor(force);

      // L'empreinte du gant sur le feutre.
      const e = empreinte.current;
      if (e !== null && typeof e.animate === 'function') {
        e.style.width = `${String(largeur * 0.8)}px`;
        e.style.left = `${String(x)}px`;
        e.style.top = `${String(y)}px`;
        e.style.transform = `rotate(${ang.toFixed(1)}deg)`;
        e.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 600, easing: 'ease-in' });
      }

      // Les éclats : de la réserve, jamais créés ici.
      const n = Math.min(RESERVE, Math.round(ECLATS[palier()] * Math.min(1.4, force)));
      const t = tirage.current++;
      for (let k = 0; k < n; k++) {
        const p = eclats.current[k];
        if (p === undefined || typeof p.animate !== 'function') continue;
        const r1 = graine(t * 97 + k);
        const r2 = graine(t * 31 + k * 7);
        const r3 = graine(t * 13 + k * 3);
        const an = r1 * Math.PI * 2;
        const dist = (90 + r2 * 200 * force) * (largeur / 300);
        const terre = k % 3 === 0;
        p.style.left = `${String(x + Math.cos(an) * 40)}px`;
        p.style.top = `${String(y + Math.sin(an) * 30)}px`;
        p.animate(
          [
            { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
            {
              transform: `translate(${(Math.cos(an) * dist).toFixed(1)}px, ${(Math.sin(an) * dist * 0.8 + (terre ? 30 : 10)).toFixed(1)}px) rotate(${((r3 - 0.5) * 400).toFixed(0)}deg)`,
              opacity: 0,
            },
          ],
          { duration: 380 + r3 * 340, easing: 'cubic-bezier(.15,.7,.3,1)' },
        );
      }
    };

    let burnKey = useStore.getState().stage.burn?.key ?? null;
    return useStore.subscribe((next, prev) => {
      const winner = slapResolvedIn(prev, next);
      if (winner !== null) {
        const st: Stage = next.stage;
        const gros = st.pile.length + st.burnedCount >= PACE.pileWonBounceFrom || st.armedLabel === 'Sandwich';
        abattre(winner, gros ? 1.6 : 1, false);
      }
      const burn = next.stage.burn;
      if (burn !== null && burn.key !== burnKey) {
        burnKey = burn.key;
        abattre(burn.seat, 0.8, true);
      }
    });
  }, [pileRect, seatRect, tableRef]);

  return (
    <div ref={couche} className="claque" aria-hidden="true">
      <div ref={empreinte} className="empreinte" dangerouslySetInnerHTML={{ __html: EMPREINTE_SVG }} />
    </div>
  );
}
