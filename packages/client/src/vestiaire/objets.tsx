/**
 * Les objets du vestiaire, dessinés à la main en SVG : le maillot de chaque
 * siège, le gant de gardien qui s'abat, le plot d'entraînement du défi, le
 * panneau LED du quatrième arbitre, et le petit matériel posé sur le tableau.
 *
 * Aucun n'est téléchargé ni généré : ce sont des chemins écrits ici. Les
 * couleurs viennent du siège (`--seat-color`) quand l'objet appartient à
 * quelqu'un, des encres du tableau sinon.
 */

import { useId } from 'react';

import type { SeatIdentity } from '../anim/tokens.js';
import { ENCRES } from './cartes.js';

const NOIR = ENCRES.noir;

/* ------------------------------------------------------------------ */
/* Le maillot                                                          */
/* ------------------------------------------------------------------ */

/** La silhouette du maillot, manches courtes, col en V. */
const MAILLOT_D =
  'M18 4l-14 9 6 13 7-4v31h26V22l7 4 6-13-14-9c-2 5-6 8-12 8s-10-3-12-8z';

/** Le motif de chaque siège, en blanc sur la couleur : la clé non colorée. */
function motif(id: string, kind: SeatIdentity['motif']): React.ReactNode {
  const blanc = '#FBFBF8';
  switch (kind) {
    case 'plein':
      return null;
    case 'points':
      return (
        <pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse">
          <circle cx="3.5" cy="3.5" r="1.6" fill={blanc} />
        </pattern>
      );
    case 'rayures':
      return (
        <pattern id={id} width="8" height="8" patternUnits="userSpaceOnUse">
          <rect x="0" y="0" width="3.6" height="8" fill={blanc} />
        </pattern>
      );
    case 'quadrille':
      return (
        <pattern id={id} width="9" height="9" patternUnits="userSpaceOnUse">
          <rect x="0" y="0" width="4.5" height="4.5" fill={blanc} />
          <rect x="4.5" y="4.5" width="4.5" height="4.5" fill={blanc} />
        </pattern>
      );
    case 'chevrons':
      return (
        <pattern id={id} width="10" height="8" patternUnits="userSpaceOnUse">
          <path d="M0 6l5-4 5 4" fill="none" stroke={blanc} strokeWidth="2" />
        </pattern>
      );
    case 'anneau':
      return (
        <pattern id={id} width="60" height="56" patternUnits="userSpaceOnUse">
          <rect x="0" y="27" width="60" height="7" fill={blanc} />
        </pattern>
      );
    case 'croix':
      return (
        <pattern id={id} width="60" height="56" patternUnits="userSpaceOnUse">
          <rect x="27" y="0" width="6" height="56" fill={blanc} />
          <rect x="0" y="27" width="60" height="6" fill={blanc} />
        </pattern>
      );
    case 'vagues':
      return (
        <pattern id={id} width="10" height="7" patternUnits="userSpaceOnUse">
          <path d="M0 4q2.5-3 5 0t5 0" fill="none" stroke={blanc} strokeWidth="1.8" />
        </pattern>
      );
  }
}

/**
 * Le jeton d'un siège : un maillot à sa couleur et à son motif, l'initiale
 * du joueur sur la poitrine, son numéro sur la manche. Quatre clés, dont
 * deux sans couleur.
 */
export function Maillot({
  identity,
  initiale,
  className = '',
}: {
  identity: SeatIdentity;
  initiale: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const pid = `m${uid}`;
  const cid = `c${uid}`;
  const pattern = motif(pid, identity.motif);
  return (
    <svg className={`maillot ${className}`} viewBox="0 0 60 56" aria-hidden="true">
      <defs>
        <clipPath id={cid}>
          <path d={MAILLOT_D} />
        </clipPath>
        {pattern}
      </defs>
      <path d={MAILLOT_D} fill={identity.color} />
      {pattern !== null && (
        <rect x="0" y="0" width="60" height="56" fill={`url(#${pid})`} opacity=".55" clipPath={`url(#${cid})`} />
      )}
      {/* Les poignets et le col, au feutre noir. */}
      <path d="M24 12c2 3 4 5 6 5s4-2 6-5" fill="none" stroke={NOIR} strokeWidth="2" strokeLinecap="round" />
      <path d={MAILLOT_D} fill="none" stroke={NOIR} strokeWidth="2.4" strokeLinejoin="round" />
      <text x="30" y="42" textAnchor="middle" className="maillot__initiale">
        {initiale}
      </text>
      <text x="51" y="17" textAnchor="middle" className="maillot__numero" transform="rotate(32 51 17)">
        {identity.seat + 1}
      </text>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Le gant de gardien                                                  */
/* ------------------------------------------------------------------ */

/** La main ouverte, doigts écartés : le contour du gant. */
export const MAIN_D =
  'M70 290C66 262 56 240 50 222 40 212 26 196 18 178c-6-14 4-24 16-16 12 8 22 24 30 34-4-20-8-46-12-70-4-22-6-44-6-60 0-14 24-16 26-2 2 20 4 44 8 66 0-30 2-60 4-84 1-16 27-16 28 0 2 24 2 54 2 82 4-26 8-50 12-70 2-16 26-14 26 2-2 24-4 48-6 72 6-16 14-34 20-46 6-14 26-8 22 8-6 22-12 46-16 72-2 34-6 84-12 124z';

/**
 * Le gant aux couleurs du siège : paume blanche en latex, bandes de la
 * couleur, poignet noir à scratch. Une chaîne SVG, pas un composant : la
 * couche de la claque le pose une fois par siège et le réutilise.
 */
export function gantSvg(couleur: string): string {
  return (
    `<svg viewBox="0 0 220 300" aria-hidden="true" overflow="visible">` +
    `<path d="${MAIN_D}" fill="#EEF1F3" stroke="${NOIR}" stroke-width="5" stroke-linejoin="round"/>` +
    `<path d="M48 120c40 10 90 10 130 0l-2 26c-40 12-88 12-126 0z" fill="${couleur}" opacity=".95"/>` +
    `<path d="M60 70l10 40M98 52l2 50M138 62l-6 44" stroke="${couleur}" stroke-width="7" stroke-linecap="round"/>` +
    `<path d="M52 110q12 5 24 0M86 94q13 5 26 0M126 104q11 4 22 0M162 124q9 3 16-2M74 190q42 14 84 0M60 140q10 3 18 0M90 128q12 3 22 0" fill="none" stroke="${NOIR}" stroke-width="2" stroke-linecap="round" opacity=".45"/>` +
    `<path d="M56 236C88 228 142 228 174 236l2 30H54z" fill="${NOIR}" stroke="${NOIR}" stroke-width="4"/>` +
    `<path d="M62 248h110" stroke="#fff" stroke-width="3" opacity=".7"/>` +
    `<path d="M58 266C90 256 140 256 170 266l6 34H52z" fill="${couleur}" stroke="${NOIR}" stroke-width="4" stroke-linejoin="round"/>` +
    `</svg>`
  );
}

/** L'empreinte laissée sur le feutre du tableau. */
export const EMPREINTE_SVG = `<svg viewBox="0 0 220 300" aria-hidden="true"><path d="${MAIN_D}" fill="rgba(60,55,50,.18)"/></svg>`;

/* ------------------------------------------------------------------ */
/* Le plot d'entraînement                                              */
/* ------------------------------------------------------------------ */

/** Un essai du défi : un plot orange, vu de dessus. */
export function Plot({ className = '' }: { className?: string }) {
  return (
    <svg className={`plot ${className}`} viewBox="0 0 54 54" aria-hidden="true">
      <ellipse cx="30" cy="34" rx="20" ry="15" fill="rgba(0,0,0,.22)" />
      <circle cx="27" cy="27" r="22" fill="#E8742A" stroke={NOIR} strokeWidth="2.5" />
      <circle cx="27" cy="27" r="13" fill="#F4A15C" />
      <circle cx="27" cy="27" r="6" fill={NOIR} opacity=".75" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Le panneau LED du quatrième arbitre                                 */
/* ------------------------------------------------------------------ */

/**
 * Le panneau qu'on lève au bord du terrain : rouge pour attendre, vert pour
 * taper. Les lettres sont tramées en diodes par un masque CSS.
 */
export function PanneauLed({
  mot,
  ton,
  className = '',
}: {
  mot: string;
  ton: 'rouge' | 'vert' | 'ambre';
  className?: string;
}) {
  return (
    <div className={`led-panneau led-panneau--${ton} ${className}`} aria-hidden="true">
      <span className="led-panneau__mot">{mot}</span>
      <i className="led-panneau__poignee" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Le petit matériel du tableau                                        */
/* ------------------------------------------------------------------ */

export function Feutre() {
  return (
    <svg viewBox="0 0 120 46" aria-hidden="true">
      <rect x="4" y="8" width="112" height="30" rx="5" fill={NOIR} />
      <rect x="88" y="4" width="28" height="38" rx="3" fill={ENCRES.rouge} />
      <path d="M12 16h60" stroke="#fff" strokeWidth="3" opacity=".25" strokeLinecap="round" />
    </svg>
  );
}

export function Chrono() {
  return (
    <svg viewBox="0 0 120 140" aria-hidden="true">
      <ellipse cx="66" cy="88" rx="46" ry="42" fill="rgba(0,0,0,.2)" />
      <rect x="50" y="4" width="20" height="14" rx="3" fill="#9aa0a6" stroke={NOIR} strokeWidth="2.5" />
      <rect x="54" y="16" width="12" height="10" fill="#6b7075" />
      <circle cx="60" cy="78" r="48" fill="#d7dbde" stroke={NOIR} strokeWidth="3" />
      <circle cx="60" cy="78" r="39" fill="#fff" stroke={NOIR} strokeWidth="2" />
      {Array.from({ length: 12 }, (_, k) => (
        <path
          key={k}
          d={`M60 43v${k % 3 ? 5 : 9}`}
          stroke={NOIR}
          strokeWidth={k % 3 ? 1.5 : 3}
          transform={`rotate(${String(k * 30)} 60 78)`}
        />
      ))}
      <path d="M60 78l14-26" stroke={ENCRES.rouge} strokeWidth="3" strokeLinecap="round" />
      <circle cx="60" cy="78" r="4" fill={NOIR} />
    </svg>
  );
}

export function Marqueur() {
  return (
    <svg viewBox="0 0 170 70" aria-hidden="true">
      <ellipse cx="92" cy="50" rx="74" ry="14" fill="rgba(0,0,0,.22)" />
      <rect x="10" y="18" width="140" height="34" rx="17" fill="#2E8B57" stroke={NOIR} strokeWidth="2.5" />
      <rect x="132" y="14" width="30" height="42" rx="8" fill={NOIR} />
      <rect x="16" y="24" width="60" height="6" rx="3" fill="#fff" opacity=".45" />
    </svg>
  );
}

export function Sifflet() {
  return (
    <svg viewBox="0 0 110 70" aria-hidden="true">
      <ellipse cx="60" cy="52" rx="44" ry="10" fill="rgba(0,0,0,.2)" />
      <path d="M8 30c0-12 10-20 24-20h52v18H60c0 12-10 22-26 22S8 42 8 30z" fill="#c9ced1" stroke={NOIR} strokeWidth="2.5" />
      <circle cx="32" cy="30" r="9" fill="#8e9599" stroke={NOIR} strokeWidth="2" />
      <path d="M84 10h12v18H84z" fill="#8e9599" stroke={NOIR} strokeWidth="2.5" />
      <path d="M96 18c8 0 10 6 6 12" fill="none" stroke={ENCRES.rouge} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
