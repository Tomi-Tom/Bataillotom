/**
 * Les cartes du Vestiaire, dessinées à la main en SVG.
 *
 * Chaque face (points, As ou figure) est un document SVG autonome, converti
 * une fois pour toutes en URL `data:` et décodé d'avance (`prechargerCartes`).
 * Au moment d'une pose ou d'une claque, le navigateur n'a plus qu'à poser une
 * image déjà décodée : la maquette mesurait des images de 33 à 83 ms quand une
 * figure de soixante chemins se construisait dans la même image que la claque.
 *
 * Les index de coin, eux, restent en texte dans le DOM : nets à toute taille,
 * dans la police de la table, et lisibles par les tests.
 *
 * Rien n'est téléchargé, rien n'est généré : chemins écrits à la main.
 */

import { rankOf, suitOf, type Card, type Rank, type Suit } from '@bataillotom/engine';

import { figureSvg, type FigureRank } from './figures.js';

/** Les encres de l'imprimeur : celles du tableau tactique. */
export const ENCRES = {
  rouge: '#C7322B',
  bleu: '#1F4FA0',
  jaune: '#F4C21B',
  noir: '#1A1D21',
  papier: '#FBFBF8',
} as const;

/** Les quatre enseignes, dans une boîte de 20 × 20. */
export const SUIT_PATHS: Record<Suit, string> = {
  H: 'M10 18.6C4.2 13.8 1 10.6 1 6.4 1 3.5 3.2 1.4 5.7 1.4c1.9 0 3.5 1.2 4.3 3 .8-1.8 2.4-3 4.3-3 2.5 0 4.7 2.1 4.7 5 0 4.2-3.2 7.4-9 12.2z',
  D: 'M10 1c1.6 3.4 4.4 6.6 7.6 9-3.2 2.4-6 5.6-7.6 9-1.6-3.4-4.4-6.6-7.6-9C5.6 7.6 8.4 4.4 10 1z',
  S: 'M10 1c-2.9 4-8.6 6.8-8.6 10.8 0 2.4 1.9 4 4.1 4 1.6 0 2.8-.8 3.6-1.9-.2 2.1-1 3.7-2.6 5h7c-1.6-1.3-2.4-2.9-2.6-5 .8 1.1 2 1.9 3.6 1.9 2.2 0 4.1-1.6 4.1-4C18.6 7 12.9 4.9 10 1z',
  C: 'M10 1.2a4.1 4.1 0 0 0-3.3 6.5A4.1 4.1 0 1 0 9 14.1c-.2 2-1 3.5-2.5 4.8h7c-1.5-1.3-2.3-2.8-2.5-4.8a4.1 4.1 0 1 0 2.3-6.4A4.1 4.1 0 0 0 10 1.2z',
};

export const isRed = (suit: Suit): boolean => suit === 'H' || suit === 'D';
const encre = (suit: Suit): string => (isRed(suit) ? ENCRES.rouge : ENCRES.noir);

/**
 * Les points des cartes de 7 à 10 : (x, y) en fractions de la zone des
 * points ; le troisième terme retourne le point, tête en bas, comme sur une
 * vraie carte.
 */
const PIPS: Partial<Record<Rank, readonly (readonly [number, number, number?])[]>> = {
  '7': [[0, 0], [1, 0], [0.5, 0.25], [0, 0.5], [1, 0.5], [0, 1, 1], [1, 1, 1]],
  '8': [[0, 0], [1, 0], [0.5, 0.25], [0, 0.5], [1, 0.5], [0.5, 0.75, 1], [0, 1, 1], [1, 1, 1]],
  '9': [[0, 0], [1, 0], [0, 0.33], [1, 0.33], [0.5, 0.5], [0, 0.67, 1], [1, 0.67, 1], [0, 1, 1], [1, 1, 1]],
  '10': [[0, 0], [1, 0], [0.5, 0.17], [0, 0.33], [1, 0.33], [0, 0.67, 1], [1, 0.67, 1], [0.5, 0.83, 1], [0, 1, 1], [1, 1, 1]],
};

const W = 150;
const H = 210;
const ouvrir = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(W)} ${String(H)}">`;

function points(rank: Rank, suit: Suit): string {
  const table = PIPS[rank] ?? [];
  // La zone des points laisse la marge des index : 46 px de chaque côté.
  const x0 = 50;
  const x1 = 100;
  const y0 = 40;
  const y1 = 170;
  const s = 26;
  return table
    .map(([fx, fy, inv]) => {
      const x = x0 + (x1 - x0) * fx;
      const y = y0 + (y1 - y0) * fy;
      const t = inv ? ` rotate(180 10 10)` : '';
      return `<g transform="translate(${(x - s / 2).toFixed(1)} ${(y - s / 2).toFixed(1)}) scale(${(s / 20).toFixed(2)})"><path d="${SUIT_PATHS[suit]}"${t ? ` transform="${t.trim()}"` : ''}/></g>`;
    })
    .join('');
}

/** L'As : une grande enseigne, cernée d'un filet, comme imprimée au tampon. */
function as(suit: Suit): string {
  const c = encre(suit);
  return (
    `<g transform="translate(37 67) scale(3.8)"><path d="${SUIT_PATHS[suit]}" fill="none" stroke="${c}" stroke-width=".9" opacity=".35" transform="translate(-.9 .6)"/>` +
    `<path d="${SUIT_PATHS[suit]}" fill="${c}"/></g>` +
    `<path d="M51 172h48" stroke="${ENCRES.noir}" stroke-width="1.4" stroke-linecap="round" opacity=".55"/>`
  );
}

/** La figure, posée dans son cadre au centre de la carte. */
function figure(rank: FigureRank, suit: Suit): string {
  const doc = figureSvg(rank, suit);
  // Un document imbriqué : la figure garde son repère 90 × 178.
  const ouverture = doc.slice(0, doc.indexOf('>') + 1);
  const propre = ouverture.replace(/\s(?:width|height|x|y)="[^"]*"/g, '').replace('<svg', '<svg x="30" y="16" width="90" height="178"');
  return propre + doc.slice(ouverture.length);
}

/** Le dessin d'une face, sans ses index (ils sont dans le DOM). */
export function faceSvg(card: Card): string {
  const rank = rankOf(card);
  const suit = suitOf(card);
  let corps: string;
  if (rank === 'J' || rank === 'Q' || rank === 'K') corps = figure(rank, suit);
  else if (rank === 'A') corps = as(suit);
  else corps = `<g fill="${encre(suit)}">${points(rank, suit)}</g>`;
  return `${ouvrir}${corps}</svg>`;
}

/**
 * Le dos : maillot rayé bleu et blanc, écusson de l'A.S. Cyrnos 1932.
 * Le texte de l'écusson est en chemins de police système : une image SVG ne
 * charge pas les polices de la page.
 */
export function dosSvg(): string {
  const bandes = Array.from({ length: 8 }, (_, k) => `<rect x="${String(8 + k * 38 - 19)}" y="0" width="19" height="${String(H)}" fill="${ENCRES.papier}"/>`).join('');
  return (
    `${ouvrir}<defs><clipPath id="dv"><rect x="8" y="8" width="134" height="194" rx="6"/></clipPath></defs>` +
    `<rect width="${String(W)}" height="${String(H)}" rx="10" fill="${ENCRES.papier}"/>` +
    `<g clip-path="url(#dv)"><rect width="${String(W)}" height="${String(H)}" fill="${ENCRES.bleu}"/>${bandes}</g>` +
    `<rect x="8" y="8" width="134" height="194" rx="6" fill="none" stroke="${ENCRES.noir}" stroke-opacity=".25"/>` +
    `<path d="M75 62l34 10v34c0 26-16 40-34 48-18-8-34-22-34-48V72z" fill="${ENCRES.noir}" stroke="${ENCRES.jaune}" stroke-width="3"/>` +
    `<path d="M75 70l27 8v28c0 21-13 32-27 39-14-7-27-18-27-39V78z" fill="${ENCRES.bleu}"/>` +
    `<circle cx="75" cy="108" r="17" fill="${ENCRES.papier}" stroke="${ENCRES.noir}" stroke-width="2"/>` +
    `<path d="M75 98l7 5-3 8h-8l-3-8z" fill="${ENCRES.noir}"/>` +
    `<path d="M75 91v7M82 103l9-3M79 111l5 8M71 111l-5 8M68 103l-9-3" stroke="${ENCRES.noir}" stroke-width="1.6"/>` +
    `<text x="75" y="87" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="10.5" letter-spacing=".5" fill="${ENCRES.jaune}">A.S.C.</text>` +
    `<text x="75" y="141" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="9.5" fill="${ENCRES.jaune}">1932</text>` +
    `</svg>`
  );
}

export const svgUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

const cache = new Map<string, string>();

/** L'URL de l'image d'une face, calculée une fois. */
export function faceUrl(card: Card): string {
  // Deux jeux (`deuxJeux`) : la même face sert aux deux exemplaires.
  const key = `${rankOf(card)}${suitOf(card)}`;
  let url = cache.get(key);
  if (url === undefined) {
    url = svgUrl(faceSvg(card));
    cache.set(key, url);
  }
  return url;
}

let dos: string | null = null;
export function dosUrl(): string {
  dos ??= svgUrl(dosSvg());
  return dos;
}

const RANKS: readonly Rank[] = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];

/** Garde les images décodées en vie : le cache du navigateur les retrouve. */
const retenues: HTMLImageElement[] = [];

/**
 * Décode d'avance les 32 faces et le dos, pendant que la table se monte.
 * Publie aussi le dos en variable CSS (`--dos-carte`) : les paquets des
 * sièges en dessinent des dizaines, toutes la même image.
 */
export function prechargerCartes(): void {
  if (typeof document === 'undefined' || retenues.length > 0) return;
  document.documentElement.style.setProperty('--dos-carte', `url("${dosUrl()}")`);
  if (typeof Image === 'undefined') return;
  const urls = [dosUrl(), ...RANKS.flatMap((r) => SUITS.map((s) => faceUrl(`${r}${s}` as Card)))];
  let i = 0;
  // Par petits paquets, entre deux images : jamais tout dans la même.
  const lot = (): void => {
    for (const url of urls.slice(i, i + 6)) {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      retenues.push(img);
      void img.decode?.().catch(() => undefined);
    }
    i += 6;
    if (i < urls.length) setTimeout(lot, 16);
  };
  lot();
}
