/*
 * Les douze figures du jeu « Le Vestiaire » : portrait de Paris simplifié,
 * dessiné à la main en chemins SVG, à double tête.
 *
 * Principe de dessin (repris de la maquette bataillotom-da-vestiaire.html) :
 * - chaque forme est un aplat « imprimé » décalé du trait (repérage [1, 0.6]),
 *   puis son contour noir à 1,2 ; l'aplat d'une forme posée devant recouvre
 *   les traits de celles de derrière ;
 * - hachures fines côté ombre, limitées au buste ;
 * - la demi-figure (dessin, nom en marge, sigle d'enseigne) est définie une
 *   fois puis réutilisée, tournée de 180° autour du centre (45, 89).
 *
 * Le document produit est autonome : il est chargé dans une <img> via une
 * URL data:, donc ni CSS externe, ni var(--…), ni police web.
 */

export type FigureRank = 'J' | 'Q' | 'K';
export type FigureSuit = 'S' | 'H' | 'D' | 'C'; // pique, cœur, carreau, trèfle

/** Les noms, pour l'accessibilité et les tests. */
export const FIGURE_NAMES: Record<FigureRank, Record<FigureSuit, string>> = {
  J: { S: 'OGIER', H: 'LA HIRE', D: 'HECTOR', C: 'LANCELOT' },
  Q: { S: 'PALLAS', H: 'JUDITH', D: 'RACHEL', C: 'ARGINE' },
  K: { S: 'DAVID', H: 'CHARLES', D: 'CÉSAR', C: 'ALEXANDRE' },
};

/* ---------- encres (la palette, et rien d'autre) ---------- */
const ROUGE = '#C7322B';
const NOIR = '#1A1D21';
// Classes d'aplat : r rouge, b bleu, j jaune, n noir, g gris, k peau, w papier.
const STYLE =
  '.f{stroke:none;transform:translate(1px,.6px)}.e{fill-rule:evenodd}' +
  '.r{fill:#C7322B}.b{fill:#1F4FA0}.j{fill:#F4C21B}.n{fill:#1A1D21}' +
  '.g{fill:#9AA0A6}.k{fill:#F2D6B9}.w{fill:#FBFBF8}';

/* Sigles d'enseigne, viewBox 0 0 20 20 (chemins de la maquette). */
const SUIT: Record<FigureSuit, string> = {
  H: 'M10 18.6C4.2 13.8 1 10.6 1 6.4 1 3.5 3.2 1.4 5.7 1.4c1.9 0 3.5 1.2 4.3 3 .8-1.8 2.4-3 4.3-3 2.5 0 4.7 2.1 4.7 5 0 4.2-3.2 7.4-9 12.2z',
  D: 'M10 1c1.6 3.4 4.4 6.6 7.6 9-3.2 2.4-6 5.6-7.6 9-1.6-3.4-4.4-6.6-7.6-9C5.6 7.6 8.4 4.4 10 1z',
  S: 'M10 1c-2.9 4-8.6 6.8-8.6 10.8 0 2.4 1.9 4 4.1 4 1.6 0 2.8-.8 3.6-1.9-.2 2.1-1 3.7-2.6 5h7c-1.6-1.3-2.4-2.9-2.6-5 .8 1.1 2 1.9 3.6 1.9 2.2 0 4.1-1.6 4.1-4C18.6 7 12.9 4.9 10 1z',
  C: 'M10 1.2a4.1 4.1 0 0 0-3.3 6.5A4.1 4.1 0 1 0 9 14.1c-.2 2-1 3.5-2.5 4.8h7c-1.5-1.3-2.3-2.8-2.5-4.8a4.1 4.1 0 1 0 2.3-6.4A4.1 4.1 0 0 0 10 1.2z',
};

/* ---------- primitives ---------- */
/** Une forme : chemin, classe d'aplat (ou '' pour un trait seul), options :
 *  'n' = aplat sans contour, 'e' = règle evenodd. */
type Forme = [d: string, aplat: string, opts?: string];
/** Marqueur : à cet endroit de la pile, on pose les hachures d'ombre. */
const HACHURES: Forme = ['', 'H'];

const r1 = (n: number) => Math.round(n * 10) / 10;
const ell = (cx: number, cy: number, rx: number, ry = rx) =>
  `M${r1(cx - rx)} ${cy}a${rx} ${ry} 0 1 0 ${r1(rx * 2)} 0a${rx} ${ry} 0 1 0 ${r1(-rx * 2)} 0z`;
const main = (x: number, y: number): Forme => [ell(x, y, 4.2, 3.2), 'k'];

/* Le buste commun ; le col en V tombe en (45, 60). */
const BUSTE = 'M8 89C8 67 19 56 34 52l11 8 11-8c15 4 26 15 26 37z';
const MANCHES = 'M8 89C8 74 13 64 21 58l5 31zM82 89c0-15-5-25-13-31l-5 31z';
const COL = 'M34 52l11 8 11-8-4-3-7 5-7-5z';
const COU = 'M41 42h8v10h-8z';
const TETE = ell(45, 33, 10, 12);
const HERMINE = 'M22 60c7-4 16-2 23 2 7-4 16-6 23-2v7c-7-4-16-2-23 2-7-4-16-6-23-2z';
const MOUCHETURES = [[29, 63.4], [37, 63.6], [53, 63.6], [61, 63.4]]
  .map(([x, y]) => `M${x} ${y}l1.2 2.6h-2.4z`).join('');
const TABLIER = 'M31 63c5 3 23 3 28 0l5 26H26z';

/** Semis de pastilles (motif de tissu), aplats sans contour. */
const semis = (pts: number[][], k: string, r = 1.4): Forme =>
  [pts.map(([x, y]) => ell(x!, y!, r)).join(''), k, 'n'];

/** Le visage de trois quarts ; `v` = sens du regard (-1 gauche, 1 droite). */
function visage(v: -1 | 1, o: { moust?: boolean } = {}): string {
  const dx = v * 1.4;
  const x = (n: number) => r1(n + dx);
  let d = `M${x(40)} 31.2q2-1.6 4 0M${x(46)} 31.2q2-1.6 4 0` +
    `M${x(45)} 33.4q${1.8 * v} 3.6 ${-0.6 * v} 4.8` +
    `M${x(42.8)} 41.4q2.2 1.2 4.4 0`;
  if (o.moust) d += `M${x(41.2)} 39.6q3.8-2 3.8 0 0-2 3.8 0`;
  return d;
}
const yeux = (v: -1 | 1) =>
  ell(r1(42 + v * 1.9), 32.7, 0.85) + ell(r1(48 + v * 1.9), 32.7, 0.85);
/** Lèvres rouges des dames, sous le trait de la bouche. */
const levres = (v: -1 | 1) => ell(r1(45 + v * 1.4), 41.7, 2.6, 1.4);

type Figure = { f: Forme[]; trait: string; points: string; levres?: -1 | 1; nom: string };

/* ======================= VALETS : jeunes, chapeau ======================= */

/** Ogier : hallebarde à gauche, toque plate, tunique bleue. */
function ogier(): Omit<Figure, 'nom'> {
  return {
    f: [
      ['M15.9 13h2.4v76h-2.4z', 'j'],
      ['M17.1 2l-1.8 7h3.6z', 'n'],
      ['M18.3 10c8 .6 11.4 5 12 12-4-2.6-8-3.2-12-2.8z', 'g'],
      ['M15.9 12l-5.4 3.6 5.4 1.6z', 'g'],
      [BUSTE, 'b'],
      [MANCHES, 'r'],
      semis([[29, 73], [45, 70], [61, 73], [37, 82], [53, 82]], 'j'),
      HACHURES,
      ['M45 60v29', ''],
      [COL, 'j'],
      [COU, 'k'],
      ['M35 29c-1 9 1 14 4 17V33zM55 29c1 9-1 14-4 17V33z', 'n'],
      [TETE, 'k'],
      // toque plate à large bord
      ['M35 23c-1-8 20-10 21-1z', 'r'],
      ['M30 25.4c5-4 26-5 31-1.4l-.6 2.8c-6-3-24-2.6-29.6.8z', 'n'],
      ['M50 15.4c4-5 9-6 12-4-4 0-7 2-10 5.4z', 'j'],
      main(17.1, 63),
    ],
    trait: visage(1),
    points: yeux(1),
  };
}

/** La Hire : hache, cape bleue sur les épaules, bonnet à plume, moustache. */
function laHire(): Omit<Figure, 'nom'> {
  return {
    f: [
      ['M70.8 26h2.4v63h-2.4z', 'j'],
      ['M73 25c7-3 12 2 12.6 12-4-3-8.6-4-12.6-3.4z', 'g'],
      ['M70.8 25.6c-4-1-6 1-6.4 4.4 2-1.6 4-1.6 6.4-.8z', 'g'],
      // cape : deux pans qui tombent des épaules
      ['M6 89C6 66 15 54 30 50l2 6c-9 4-14 14-15 33zM84 89c0-23-9-35-24-39l-2 6c9 4 14 14 15 33z', 'b'],
      ['M14 89C14 70 22 58 34 53l11 7 11-7c12 5 20 17 20 36z', 'r'],
      ['M28 66l17 8 17-8v4.4l-17 8-17-8z', 'j'],
      HACHURES,
      [COL, 'w'],
      [COU, 'k'],
      ['M35 30c-1 9 1 14 4 16V33zM55 30c1 9-1 14-4 16V33z', 'n'],
      [TETE, 'k'],
      // bonnet rond, revers et plume
      ['M35 24c-1-10 4-14 10-14s11 4 10 14z', 'j'],
      ['M32.6 27c-1-4 2-6 4-6 5 1.6 12 1.6 17 0 2 0 5 2 4 6-7-2.4-18-2.4-25 0z', 'r'],
      ['M38 19c-8-2-13-8-13-15 4 5 9 8 14.6 11z', 'b'],
      main(72, 62),
    ],
    trait: visage(-1, { moust: true }),
    points: yeux(-1),
  };
}

/** Hector : hallebarde à droite, chapeau à grand bord et plumes. */
function hector(): Omit<Figure, 'nom'> {
  return {
    f: [
      ['M71.8 13h2.4v76h-2.4z', 'j'],
      ['M73 3l-1.8 7h3.6z', 'n'],
      ['M71.8 10c-8 .6-11 5-11.6 11.6 4-2.4 7.6-3 11.6-2.6z', 'g'],
      [BUSTE, 'j'],
      [MANCHES, 'b'],
      ['M45 60l-6 29M45 60l6 29', ''],
      semis([[24, 76], [66, 76], [45, 72]], 'r', 1.6),
      HACHURES,
      [COL, 'r'],
      [COU, 'k'],
      ['M35 29c-2 8 0 13 3 15V33zM55 29c2 8 0 13-3 15V33z', 'j'],
      [TETE, 'k'],
      // grand bord noir, calotte rouge, deux plumes
      ['M38 22c-2-9 15-11 16-1z', 'r'],
      ['M28 25.6c4-5 31-6 35-1-1 2.6-33 3.6-35 1z', 'n'],
      ['M40 18c-6-6-6-13-2-16 0 5 2 9 5 13z', 'b'],
      ['M42 17c-1-7 2-12 7-13-2 4-3 8-3 12z', 'w'],
      main(73, 62),
    ],
    trait: visage(-1),
    points: yeux(-1),
  };
}

/** Lancelot : lance à fanion, écu fleurdelysé, chaperon noir. */
function lancelot(): Omit<Figure, 'nom'> {
  return {
    f: [
      ['M14.4 9h2.2v80h-2.4z', 'j'],
      ['M15.5 1l-2.4 8h4.8z', 'g'],
      ['M16.6 12l12 4.4-12 4.4z', 'r'],
      [BUSTE, 'r'],
      [MANCHES, 'b'],
      semis([[27, 76], [40, 82], [33, 68]], 'j'),
      HACHURES,
      [COL, 'j'],
      [COU, 'k'],
      ['M35 29c-1 9 1 14 4 17V33zM55 29c1 9-1 14-4 17V33z', 'j'],
      [TETE, 'k'],
      ['M34 26c-2-9 3-14 11-14s13 5 11 14c-3-3-6-4-11-4s-8 1-11 4z', 'n'],
      ['M34.6 23.2c6-3 15-3 20.8 0l-.4 3c-6-3-14-3-20 0z', 'j'],
      main(15.5, 63),
      // écu
      ['M53 54h22v11c0 9-5 14-11 17-6-3-11-8-11-17z', 'b'],
      // fleur de lys
      ['M64 56.6c-2.4 3-2.6 6.6 0 10.2 2.6-3.6 2.4-7.2 0-10.2zM63.4 67.4c-1-3.4-5-5.4-6.8-3-1 1.6.4 3.6 2.4 3.2 0-1.6 2-1.4 4.4-.2zM64.6 67.4c1-3.4 5-5.4 6.8-3 1 1.6-.4 3.6-2.4 3.2 0-1.6-2-1.4-4.4-.2zM60.4 67.2h7.2v2h-7.2zM64 69.2l-2 4h4z', 'j', 'n'],
    ],
    trait: visage(-1),
    points: yeux(-1),
  };
}

/* ======================= DAMES : voile ou cheveux longs ======================= */

/** Pallas : casque à cimier, bouclier rond, fleur ; buste en armure. */
function pallas(): Omit<Figure, 'nom'> {
  return {
    f: [
      [BUSTE, 'g'],
      ['M24 89l4-26c6 3 28 3 34 0l4 26z', 'r'],
      ['M24 70h42M23 79h44', ''],
      HACHURES,
      [COL, 'j'],
      ['M34 30C31 42 29 52 24 60l11-8 2-20zM56 30c3 12 5 22 10 30l-11-8-2-20z', 'n'],
      [COU, 'k'],
      [TETE, 'k'],
      // casque, garde jaune, cimier rouge
      ['M34 31c-2-12 4-18 11-18s13 6 11 18c-3-3-6-5-11-5s-8 2-11 5z', 'g'],
      ['M34.6 27c5-3.4 15-3.4 20.8 0l.2 3.2c-6-3.6-15-3.6-21.2 0z', 'j'],
      ['M40 14c1-9 12-12 19-7-6 0-10 3-12 7.4z', 'r'],
      // fleur tenue à gauche
      ['M19.4 88c2-19 2-29 0-41h1.4c2 12 2 22 0 41z', 'n'],
      ['M14 46c0-8 6-10 6-10s6 2 6 10c-3-2-9-2-12 0z', 'r'],
      main(22, 64),
      // bouclier
      [ell(67, 70, 13), 'j'],
      [ell(67, 70, 9.4), 'b'],
      [ell(67, 70, 2.6), 'j'],
      ['M67 57.8v5M67 77.2v5M54.8 70h5M74.2 70h5', ''],
    ],
    trait: visage(-1),
    levres: -1,
    points: yeux(-1),
  };
}

/** Judith : cheveux longs blonds, petite couronne, éventail ouvert. */
function judith(): Omit<Figure, 'nom'> {
  return {
    f: [
      [BUSTE, 'r'],
      [MANCHES, 'j'],
      [TABLIER, 'b'],
      semis([[35, 74], [45, 70], [55, 74], [40, 83], [50, 83]], 'j'),
      HACHURES,
      [COL, 'w'],
      ['M33 28C29 42 27 52 21 61l13-8 2-22zM57 28c4 14 6 24 12 33l-13-8-2-22z', 'j'],
      [COU, 'k'],
      [TETE, 'k'],
      ['M35 26c2-6 6-8 10-8s8 2 10 8c-4-3-16-3-20 0z', 'j'],
      ['M37 22l2-7 3 4 3-7 3 7 3-4 2 7z', 'r'],
      // éventail tenu à droite
      ['M65 67L52.6 59A14 14 0 0 1 77.4 59z', 'j'],
      ['M65 67l-6-13.4M65 67V52.6M65 67l6-13.4', ''],
      ['M65 67l-12.4-8 1.2-2.6zM65 67l6-13.4 3 1.4z', 'r', 'n'],
      main(65, 68),
    ],
    trait: visage(1),
    levres: 1,
    points: yeux(1),
  };
}

/** Rachel : couronne au losange, nattes noires, lys levé à droite. */
function rachel(): Omit<Figure, 'nom'> {
  return {
    f: [
      [BUSTE, 'j'],
      [MANCHES, 'r'],
      [TABLIER, 'b'],
      ['M45 64v25', ''],
      HACHURES,
      [COL, 'r'],
      // nattes
      ['M35 30c-3 8-3 16-1 24l4-1c-1-8-1-15 1-22zM55 30c3 8 3 16 1 24l-4-1c1-8 1-15-1-22z', 'n'],
      [COU, 'k'],
      [TETE, 'k'],
      ['M35 29c0-7 4-10 10-10s10 3 10 10c-3-4-17-4-20 0z', 'n'],
      ['M34 22V13l4 4 3-6 4 5 4-5 3 6 4-4v9z', 'j'],
      ['M45 14.4l2.4 3.2-2.4 3.2-2.4-3.2z', 'r'],
      // fleur levée à droite
      ['M68 88c1-12 1-20-1-30h1.4c2 10 2 18 1 30z', 'n'],
      ['M68.4 57c-6 0-9.6-5-8.4-11 4 1 7.4 5 8.4 11zM70 57c6 0 9.6-5 8.4-11-4 1-7.4 5-8.4 11z', 'r'],
      ['M69.2 57c-3.6-3.6-3.6-9.6 0-13.4 3.6 3.8 3.6 9.8 0 13.4z', 'j'],
      main(68, 66),
    ],
    trait: visage(1),
    levres: 1,
    points: yeux(1),
  };
}

/** Argine : voile blanc sous un bandeau, rose tenue à gauche. */
function argine(): Omit<Figure, 'nom'> {
  return {
    f: [
      [BUSTE, 'b'],
      [TABLIER, 'j'],
      ['M31 72h28M30 80h30', ''],
      HACHURES,
      [COL, 'j'],
      // voile : encadre le visage et tombe sur les épaules
      ['M33 32c-1-13 5-20 12-20s13 7 12 20c1 9 4 16 10 22l-9 3c-4-7-5-14-5-24H36c0 10-1 17-5 24l-9-3c6-6 9-13 11-22z', 'w'],
      [COU, 'k'],
      [TETE, 'k'],
      ['M35 22.6c6-3 14-3 20 0v3c-6-3-14-3-20 0z', 'j'],
      [ell(45, 22.6, 1.6), 'r'],
      // rose
      ['M23.4 88c1-12 1-20-1-28h1.4c2 8 2 16 1 28z', 'n'],
      ['M24.6 62c3-4 7-5 9.4-3.4-2 3.6-5.6 4.6-9.4 3.4z', 'n'],
      ['M17 51c-1-4 2-7 5-6.6 2-2.4 6-2 7 .6 3 .4 4 4 2.4 6.4 1 3-1.6 6-4.6 5.4-2 2-5.6 1.6-6.6-.8-3 0-4.6-3-3.2-5z', 'r'],
      ['M20 50.4c2.4 2.6 6.4 2.6 8.6 0M22 47.4c1.4 2 3.6 2 5 0M20.6 54.4c2 1.8 5 1.8 7 0', ''],
      main(24, 66),
    ],
    trait: visage(1),
    levres: 1,
    points: yeux(1),
  };
}

/* ======================= ROIS : barbe (sauf Charles), couronne ======================= */

/** David : la harpe, couronne fleuronnée, barbe noire. */
function david(): Omit<Figure, 'nom'> {
  return {
    f: [
      [BUSTE, 'b'],
      [MANCHES, 'r'],
      semis([[45, 74], [36, 80], [54, 80]], 'j'),
      HACHURES,
      [HERMINE, 'w'],
      [MOUCHETURES, 'n', 'n'],
      [COU, 'k'],
      ['M35 29c-1 9 1 14 4 17V33zM55 29c1 9-1 14-4 17V33z', 'n'],
      [TETE, 'k'],
      ['M36 37c0 11 5 15 9 15s9-4 9-15c-3 4-6 5-9 5s-6-1-9-5z', 'n'],
      ['M33 25V13l4 5 4-8 4 6 4-6 4 8 4-5v12z', 'j'],
      ['M33 22h24v4H33z', 'r'],
      // la harpe : cadre jaune évidé, cordes
      ['M9 40c7-4 16-1 24 6L16 88h-6zM13 46v34l13-30c-5-4-9-5-13-4z', 'j', 'e'],
      ['M16 47v26.4M19 47.4v19.4M22 48v12.6', ''],
      main(24, 67),
    ],
    trait: visage(-1),
    points: yeux(-1),
  };
}

/** Charles : imberbe, cheveux longs, couronne fermée, épée levée derrière la tête. */
function charles(): Omit<Figure, 'nom'> {
  return {
    f: [
      // l'épée, en diagonale derrière la tête
      ['M27.4 4.4l3-1.4 34.4 52.6-2.6 1.6z', 'g'],
      [BUSTE, 'r'],
      ['M8 89C8 70 15 60 25 56l3 33zM82 89c0-19-7-29-17-33l-3 33z', 'b'],
      semis([[16, 78], [74, 78], [20, 68], [70, 68]], 'j', 1.2),
      HACHURES,
      [HERMINE, 'w'],
      [MOUCHETURES, 'n', 'n'],
      [COU, 'k'],
      // longues mèches blondes
      ['M35 27c-4 10-4 19 0 25l5-4c-3-6-3-12-2-18zM55 27c4 10 4 19 0 25l-5-4c3-6 3-12 2-18z', 'j'],
      [TETE, 'k'],
      // couronne fermée : calotte rouge, arceau, croix
      ['M35 22c0-9 20-9 20 0z', 'r'],
      ['M44 12.4h2v10h-2z', 'j'],
      ['M44 7h2v6h-2zM42 9h6v2h-6z', 'j'],
      ['M34 21h22v4.6H34z', 'j'],
      // garde et poignée, main droite
      ['M58.6 55.4l9.4-6.2 1 1.6-9.4 6.2z', 'j'],
      ['M63 56l3.4 5.4-2 1.2-3.4-5.4z', 'n'],
      main(66, 63),
    ],
    trait: visage(-1),
    points: yeux(-1),
  };
}

/** César : de profil vers la gauche, couronne à pointes, sceptre au losange. */
function cesar(): Omit<Figure, 'nom'> {
  return {
    f: [
      [BUSTE, 'j'],
      [MANCHES, 'r'],
      ['M8 89C8 74 13 64 21 58M26 89l-5-31', ''],
      ['M30 70h30l-3 6H33z', 'b'],
      HACHURES,
      [COL, 'b'],
      [COU, 'k'],
      // profil : front, nez, lèvres, menton, nuque
      ['M54 24c-4-4-14-4-17 2-1 2-1.4 4-1.2 5.4l-3.4 5 3 1.2-.2 2 1 1.2-.6 1.4c1.4 2.4 5 3.6 8 3.6L44 50h7l2-6c4-3 5-9 4-14-.4-2.6-1.4-4.6-3-6z', 'k'],
      // nuque et cheveux
      ['M49 25c6 1 9 7 8 14l-2 6-3-2c2-6 1-12-3-16z', 'n'],
      // barbe en pointe vers l'avant
      ['M37 42c-2 4-1 9 2 11 4 1 9-1 11-6l-1-8c-3 2-7 3-12 3z', 'n'],
      ['M34 24.6V13l4 6 3-9 4 7 4-7 3 9 4-6v11.6z', 'j'],
      ['M34 22h24v4H34z', 'r'],
      // sceptre devant, à gauche
      ['M17.8 28h2.4v61h-2.4z', 'j'],
      [ell(19, 25, 3.4), 'j'],
      ['M19 13l3.2 4.4-3.2 4.4-3.2-4.4z', 'r'],
      main(19.6, 64),
    ],
    // œil, sourcil, oreille
    trait: 'M37.4 30.4q2-1.2 4 .2M39 33.2q1.4-1 2.6.2M49 32c2 0 2.6 4 0 5M35.4 39.2h1.6',
    points: ell(39.6, 33.4, 0.8),
  };
}

/** Alexandre : globe crucifère, couronne perlée, barbe fourchue grise. */
function alexandre(): Omit<Figure, 'nom'> {
  return {
    f: [
      [BUSTE, 'r'],
      ['M8 89C8 70 15 60 25 56l3 33zM82 89c0-19-7-29-17-33l-3 33z', 'j'],
      ['M12 82l12-6M14 72l11-5M78 82l-12-6M76 72l-11-5', ''],
      HACHURES,
      [COL, 'j'],
      ['M33 54c4 8 20 8 24 0', ''],
      ['M45 61.4l2.6 3.4-2.6 3.4-2.6-3.4z', 'b'],
      [COU, 'k'],
      ['M35 29c-1 9 1 14 4 17V33zM55 29c1 9-1 14-4 17V33z', 'g'],
      [TETE, 'k'],
      // barbe fourchue
      ['M36 37c0 9 3 13 6 17l3-4 3 4c3-4 6-8 6-17-3 4-6 5-9 5s-6-1-9-5z', 'g'],
      // couronne aux pointes perlées
      ['M33 25V15c3 0 4 3 4 6 0-4 2-8 5-9 1 4 2 6 3 6s2-2 3-6c3 1 5 5 5 9 0-3 1-6 4-6v10z', 'j'],
      ['M33 22h24v4H33z', 'b'],
      [ell(45, 10, 1.6) + ell(33, 13.4, 1.4) + ell(57, 13.4, 1.4), 'w'],
      // le globe crucifère, posé sur la main gauche
      ['M66 41h2v7h-2zM64 43h6v2h-6z', 'j'],
      [ell(67, 54.6, 6.6), 'j'],
      ['M60.4 54.6h13.2M67 48v13.2', ''],
      main(67, 63),
    ],
    trait: visage(1),
    points: yeux(1),
  };
}

const DESSINS: Record<FigureRank, Record<FigureSuit, () => Omit<Figure, 'nom'>>> = {
  J: { S: ogier, H: laHire, D: hector, C: lancelot },
  Q: { S: pallas, H: judith, D: rachel, C: argine },
  K: { S: david, H: charles, D: cesar, C: alexandre },
};

/** Le panneau central d'une figure : un document SVG complet et autonome
 *  (avec xmlns="http://www.w3.org/2000/svg", viewBox="0 0 90 178"), prêt à être
 *  converti en URL data: et affiché dans une <img>. */
export function figureSvg(rank: FigureRank, suit: FigureSuit): string {
  const fig = DESSINS[rank][suit]();
  const nom = FIGURE_NAMES[rank][suit];
  const id = `fig${rank}${suit}`;
  // hachures côté ombre (droite), découpées sur le buste
  let h = '';
  for (let i = 0; i < 9; i++) h += `M${57 + i * 3} 89l9-14`;
  const corps = fig.f.map(([d, k, o = '']) => {
    if (k === 'H') return `<path d="${h}" stroke-width=".7" opacity=".7" clip-path="url(#${id}c)"/>`;
    const fill = k ? `<path class="f ${k}${o.includes('e') ? ' e' : ''}" d="${d}"/>` : '';
    return o.includes('n') ? fill : `${fill}<path d="${d}"/>`;
  }).join('');
  const coul = suit === 'H' || suit === 'D' ? ROUGE : NOIR;
  const moitie =
    `<g fill="none" stroke="${NOIR}" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round">` +
    `${corps}${fig.levres ? `<path class="r" stroke="none" d="${levres(fig.levres)}"/>` : ''}<path d="${fig.trait}"/><path d="${fig.points}" fill="${NOIR}" stroke="none"/></g>` +
    `<text x="7" y="14" transform="rotate(-90 7 14)" font-size="6.2" letter-spacing=".9" text-anchor="end" fill="${NOIR}" ` +
    `font-family="Public Sans, Arial, Helvetica, sans-serif" font-weight="700">${nom}</text>` +
    `<path transform="translate(76 8) scale(.5)" fill="${coul}" d="${SUIT[suit]}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 178" width="90" height="178">` +
    `<defs><style>${STYLE}</style><clipPath id="${id}c"><path d="${BUSTE}"/></clipPath>` +
    `<clipPath id="${id}m"><rect x="1" y="1" width="88" height="88"/></clipPath>` +
    `<g id="${id}h" clip-path="url(#${id}m)">${moitie}</g></defs>` +
    `<rect x=".8" y=".8" width="88.4" height="176.4" rx="3" fill="#FFFFFF" stroke="${NOIR}"/>` +
    `<use href="#${id}h"/><use href="#${id}h" transform="rotate(180 45 89)"/>` +
    `<path d="M1 89h88" stroke="${NOIR}"/></svg>`;
}
