/**
 * Le tableau tactique du coach, posé à plat sur le carrelage du vestiaire.
 *
 * Peint une fois au canvas, à la main : carreaux un à un, cadre d'aluminium,
 * traces de feutre mal effacées, terrain tracé à main levée autour du tas,
 * consignes du coach au feutre rouge. Trois calques, comme pour le Bistrot
 * (rapport « HUD et 3D », B.1) :
 *
 * - `a` : la couleur (l'albédo) ;
 * - `h` : le relief, lu par le shader du palier haut (joints creusés, cadre
 *   en saillie, traits de feutre à peine épais) ;
 * - `s` : la brillance (le tableau blanc luit, les joints non).
 *
 * Aux paliers bas et moyen, la lumière est cuite dans `a` (`cuireLumiere`) :
 * soleil bas du vasistas en verre armé en haut à droite, tube fluo froid,
 * vignette. Le palier haut relit le relief sous un tube qui suit le pointeur.
 *
 * Tout tirage au sort part d'une graine fixe : le tableau est le même à
 * chaque cuisson, rien ne tremble quand la fenêtre change de taille.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Geometrie {
  W: number;
  H: number;
  mob: boolean;
  /** Échelle des objets : 1 en 1080 de haut. */
  k: number;
  /** Le tableau blanc, cadre compris. */
  tableau: Rect;
  /** Le centre du terrain : le tas. */
  centre: { x: number; y: number };
  /** Le rond central, autour du tas. */
  rayon: number;
  /** Faut-il tracer le terrain (table, salon) ou laisser le tableau nu ? */
  terrain: boolean;
  /** Le tube fluo, pour la lumière du palier haut. */
  lampe: { x: number; y: number };
}

export interface Calques {
  a: CanvasRenderingContext2D;
  h: CanvasRenderingContext2D | null;
  s: CanvasRenderingContext2D | null;
}

/** La lumière du vestiaire, pour le shader du palier haut. */
export const LUMIERE = {
  couleur: [0.36, 0.38, 0.41] as const,
  ambiante: [0.8, 0.81, 0.82] as const,
  couleurSiege: [0.16, 0.11, 0.06] as const,
  hauteurSiege: 160,
  hauteur: 640,
  relief: 4,
  brillance: 46,
  speculaire: 0.55,
  echelleGl: 0.75,
  chute: (W: number, H: number) => Math.max(W, H) * 0.6,
};

export const ENCRE = {
  tableau: '#EEF0EC',
  bleu: 'rgba(31,79,160,.78)',
  rouge: 'rgba(199,50,43,.85)',
  noir: 'rgba(26,29,33,.7)',
};

export function hasard(graine: number): () => number {
  let a = graine | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function calque(w: number, h: number, echelle: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * echelle));
  c.height = Math.max(1, Math.round(h * echelle));
  const x = c.getContext('2d')!;
  x.scale(echelle, echelle);
  return [c, x];
}

type Ctx = CanvasRenderingContext2D;

/** Un trait de feutre à main levée : chaque point tremble un peu. */
function trait(
  c: Ctx,
  pts: readonly (readonly [number, number])[],
  rnd: () => number,
  couleur: string,
  largeur: number,
): void {
  c.strokeStyle = couleur;
  c.lineWidth = largeur;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  pts.forEach(([x, y], i) => {
    const j = (rnd() - 0.5) * 3;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x + j, y + j);
  });
  c.stroke();
}

const seg = (x0: number, y0: number, x1: number, y1: number, n = 12): [number, number][] =>
  Array.from({ length: n + 1 }, (_, k) => [x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);

function fleche(c: Ctx, pts: [number, number][], rnd: () => number, k: number): void {
  trait(c, pts, rnd, ENCRE.rouge, 6 * k);
  const a = pts[pts.length - 2]!;
  const b = pts[pts.length - 1]!;
  const an = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const L = 26 * k;
  trait(
    c,
    [
      [b[0] - Math.cos(an - 0.5) * L, b[1] - Math.sin(an - 0.5) * L],
      b,
      [b[0] - Math.cos(an + 0.5) * L, b[1] - Math.sin(an + 0.5) * L],
    ],
    rnd,
    ENCRE.rouge,
    6 * k,
  );
}

/**
 * Peint les trois calques. `h` et `s` ne sont fournis qu'au palier haut.
 * Rien ici n'éclaire : la lumière est cuite à part (`cuireLumiere`).
 */
export async function peindre({ a, h, s }: Calques, G: Geometrie): Promise<void> {
  const { W, H, k, tableau: T } = G;
  const rnd = hasard(1932);

  /* --- Le carrelage : carreaux de 15, joints gris, un peu sale vers la rigole --- */
  const pas = Math.round(66 * k);
  a.fillStyle = '#9aa096';
  a.fillRect(0, 0, W, H);
  h?.fillRect(0, 0, 0, 0);
  if (h) {
    h.fillStyle = '#4c4c4c';
    h.fillRect(0, 0, W, H);
  }
  if (s) {
    s.fillStyle = '#000';
    s.fillRect(0, 0, W, H);
  }
  for (let y = -20; y < H; y += pas) {
    for (let x = -10; x < W; x += pas) {
      const v = 212 + Math.floor(rnd() * 14);
      a.fillStyle = `rgb(${String(v)},${String(v + 3)},${String(v - 4)})`;
      a.fillRect(x + 2, y + 2, pas - 4, pas - 4);
      if (h) {
        h.fillStyle = '#9a9a9a';
        h.fillRect(x + 2, y + 2, pas - 4, pas - 4);
      }
      if (s) {
        s.fillStyle = '#5a5a5a';
        s.fillRect(x + 3, y + 3, pas - 6, pas - 6);
      }
    }
  }

  /* --- La rigole et son caillebotis, à gauche --- */
  const rig = Math.max(10, Math.round(T.x * 0.55));
  if (rig > 12) {
    a.fillStyle = '#6b706a';
    a.fillRect(0, 0, rig, H);
    a.fillStyle = '#4a4e4a';
    for (let y = 10; y < H; y += 18 * k) a.fillRect(rig * 0.2, y, rig * 0.6, 8 * k);
    if (h) {
      h.fillStyle = '#1a1a1a';
      h.fillRect(0, 0, rig, H);
    }
  }

  /* --- Le tableau : cadre d'aluminium, ombre portée sur le carrelage --- */
  const bord = Math.round(14 * k);
  a.save();
  a.shadowColor = 'rgba(30,30,25,.5)';
  a.shadowBlur = 26 * k;
  a.shadowOffsetX = -10 * k;
  a.shadowOffsetY = 14 * k;
  a.fillStyle = '#b7bcbf';
  a.beginPath();
  a.roundRect(T.x - bord, T.y - bord, T.w + bord * 2, T.h + bord * 2, bord);
  a.fill();
  a.restore();
  a.fillStyle = ENCRE.tableau;
  a.fillRect(T.x, T.y, T.w, T.h);
  a.strokeStyle = '#e4e8ea';
  a.lineWidth = 3;
  a.strokeRect(T.x - bord * 0.65, T.y - bord * 0.65, T.w + bord * 1.3, T.h + bord * 1.3);
  if (h) {
    h.fillStyle = '#ffffff';
    h.fillRect(T.x - bord, T.y - bord, T.w + bord * 2, T.h + bord * 2);
    h.fillStyle = '#d0d0d0';
    h.fillRect(T.x, T.y, T.w, T.h);
  }
  if (s) {
    s.fillStyle = '#8a8a8a';
    s.fillRect(T.x - bord, T.y - bord, T.w + bord * 2, T.h + bord * 2);
    s.fillStyle = '#e6e6e6';
    s.fillRect(T.x, T.y, T.w, T.h);
  }

  a.save();
  a.beginPath();
  a.rect(T.x, T.y, T.w, T.h);
  a.clip();

  /* --- Les traces fantômes : feutre mal effacé, chiffon passé en rond --- */
  for (let i = 0; i < 26; i++) {
    a.strokeStyle = `rgba(${rnd() < 0.5 ? '40,70,140' : '150,60,50'},${(0.05 + rnd() * 0.06).toFixed(3)})`;
    a.lineWidth = (6 + rnd() * 14) * k;
    a.lineCap = 'round';
    a.beginPath();
    const x = T.x + rnd() * T.w;
    const y = T.y + rnd() * T.h;
    a.moveTo(x, y);
    a.bezierCurveTo(
      x + (rnd() * 300 - 150) * k,
      y + (rnd() * 200 - 100) * k,
      x + (rnd() * 300 - 150) * k,
      y + (rnd() * 200 - 100) * k,
      x + (rnd() * 400 - 200) * k,
      y + (rnd() * 160 - 80) * k,
    );
    a.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const x = T.x + rnd() * T.w;
    const y = T.y + rnd() * T.h;
    const g = a.createRadialGradient(x, y, 10, x, y, 160 * k);
    g.addColorStop(0, 'rgba(120,130,150,.09)');
    g.addColorStop(1, 'rgba(120,130,150,0)');
    a.fillStyle = g;
    a.fillRect(x - 160 * k, y - 160 * k, 320 * k, 320 * k);
  }

  if (G.terrain) peindreTerrain(a, G, rnd);
  a.restore();

  // Les polices du feutre doivent être prêtes : sinon le canvas écrit les
  // consignes dans la police de secours, une fois pour toutes.
  await Promise.resolve();
}

/** Le terrain au feutre bleu, et la tactique du coach au feutre rouge. */
function peindreTerrain(a: Ctx, G: Geometrie, rnd: () => number): void {
  const { tableau: T, centre: C, k, rayon: R, mob } = G;
  const m = Math.max(18, Math.min(T.w, T.h) * 0.045);
  const x0 = T.x + m;
  const x1 = T.x + T.w - m;
  const y0 = T.y + m;
  const y1 = T.y + T.h - m;
  const l = 7 * k;
  trait(a, [...seg(x0, y0, x1, y0 - 4), ...seg(x1, y0 - 4, x1 + 4, y1), ...seg(x1 + 4, y1, x0 - 4, y1 + 4), ...seg(x0 - 4, y1 + 4, x0, y0)], rnd, ENCRE.bleu, l);
  // La ligne médiane, coupée par le rond central.
  trait(a, seg(C.x, y0, C.x - 2, C.y - R, 6), rnd, ENCRE.bleu, l);
  trait(a, seg(C.x - 2, C.y + R, C.x + 2, y1, 8), rnd, ENCRE.bleu, l);
  trait(
    a,
    Array.from({ length: 41 }, (_, i) => [
      C.x + Math.cos((i / 40) * 6.3) * R * (1 + Math.sin(i) * 0.008),
      C.y + Math.sin((i / 40) * 6.3) * R * 0.93,
    ] as [number, number]),
    rnd,
    ENCRE.bleu,
    l,
  );
  if (mob) return;
  // Les surfaces de réparation et les buts, de chaque côté.
  const sw = Math.min((x1 - x0) * 0.13, 230 * k);
  const sh = (y1 - y0) * 0.3;
  const cy = (y0 + y1) / 2;
  trait(a, [[x0, cy - sh], [x0 + sw, cy - sh + 2], [x0 + sw - 2, cy + sh], [x0, cy + sh + 2]], rnd, ENCRE.bleu, l);
  trait(a, [[x1, cy - sh], [x1 - sw, cy - sh - 2], [x1 - sw + 2, cy + sh], [x1, cy + sh - 2]], rnd, ENCRE.bleu, l);
  const gw = Math.min(70 * k, m * 0.9);
  const gh = sh * 0.4;
  trait(a, [[x0, cy - gh], [x0 - gw, cy - gh + 2], [x0 - gw, cy + gh], [x0, cy + gh - 2]], rnd, 'rgba(31,79,160,.6)', 6 * k);
  trait(a, [[x1, cy - gh], [x1 + gw, cy - gh - 2], [x1 + gw, cy + gh], [x1, cy + gh + 2]], rnd, 'rgba(31,79,160,.6)', 6 * k);

  // La tactique : trois flèches qui convergent vers le tas, des croix, deux
  // consignes. Placées en fractions du terrain, loin des sièges des flancs.
  const X = (f: number) => x0 + (x1 - x0) * f;
  const Y = (f: number) => y0 + (y1 - y0) * f;
  const vers = (fx: number, fy: number, ang: number): [number, number][] => {
    const ex = C.x + Math.cos(ang) * R * 1.12;
    const ey = C.y + Math.sin(ang) * R * 1.05;
    const sx = X(fx);
    const sy = Y(fy);
    return [[sx, sy], [(sx + ex) / 2 + 30 * k, (sy + ey) / 2 - 20 * k], [ex, ey]];
  };
  fleche(a, vers(0.27, 0.86, 2.4), rnd, k);
  fleche(a, vers(0.73, 0.16, -0.7), rnd, k);
  fleche(a, vers(0.26, 0.16, -2.3), rnd, k);
  for (const [fx, fy] of [[0.36, 0.6], [0.66, 0.64], [0.78, 0.4]] as const) {
    const x = X(fx);
    const y = Y(fy);
    const d = 16 * k;
    trait(a, [[x - d, y - d], [x + d, y + d]], rnd, ENCRE.noir, 6 * k);
    trait(a, [[x + d, y - d], [x - d, y + d]], rnd, ENCRE.noir, 6 * k);
  }
  a.font = `${String(Math.round(40 * k))}px "Permanent Marker", cursive`;
  a.fillStyle = 'rgba(199,50,43,.8)';
  a.save();
  a.translate(X(0.7), Y(0.93));
  a.rotate(-0.06);
  a.fillText('PRESSING !', 0, 0);
  a.restore();
  a.fillStyle = 'rgba(31,79,160,.75)';
  a.font = `${String(Math.round(34 * k))}px "Permanent Marker", cursive`;
  a.save();
  a.translate(X(0.05), Y(0.97));
  a.rotate(-0.03);
  a.fillText('Marquage serré', 0, 0);
  a.restore();
}

/**
 * La lumière cuite (paliers bas et moyen, et repli sans WebGL) : le soleil
 * bas entre par le vasistas en haut à droite, à travers le verre armé ; le
 * tube fluo refroidit tout le reste ; les coins tombent dans l'ombre.
 */
export function cuireLumiere(a: Ctx, G: Geometrie): void {
  soleil(a, G, 1);
  const { W, H } = G;
  a.fillStyle = 'rgba(190,215,225,.08)';
  a.fillRect(0, 0, W, H);
  const r0 = Math.min(W, H) * 0.48;
  const g = a.createRadialGradient(G.centre.x, G.centre.y, r0, G.centre.x, G.centre.y, Math.max(W, H) * 0.62);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(20,24,28,.48)');
  a.fillStyle = g;
  a.fillRect(0, 0, W, H);
}

/**
 * Le rai de soleil, cuit dans l'albédo à tous les paliers : il ne bouge pas,
 * le soleil d'une mi-temps est bas et lent. Le palier haut le garde et y
 * ajoute le reflet mobile du tube.
 */
export function soleil(a: Ctx, G: Geometrie, force: number): void {
  const { W, H, k } = G;
  a.save();
  a.beginPath();
  a.moveTo(W * 0.61, -40);
  a.lineTo(W + 40, -40);
  a.lineTo(W + 40, H * 0.48);
  a.lineTo(W * 0.78, H * 0.7);
  a.closePath();
  const g = a.createLinearGradient(W * 0.99, 0, W * 0.68, H * 0.65);
  g.addColorStop(0, `rgba(255,214,140,${(0.42 * force).toFixed(2)})`);
  g.addColorStop(1, `rgba(255,214,140,${(0.08 * force).toFixed(2)})`);
  a.fillStyle = g;
  a.fill();
  a.clip();
  // L'ombre du grillage du verre armé.
  a.strokeStyle = `rgba(80,60,30,${(0.11 * force).toFixed(2)})`;
  a.lineWidth = 2;
  const p = 34 * k;
  for (let i = -30; i < 40; i++) {
    a.beginPath();
    a.moveTo(W * 0.61 + i * p, -40);
    a.lineTo(W * 0.61 + i * p - 420 * k, H * 0.75);
    a.stroke();
    a.beginPath();
    a.moveTo(W * 0.61 + i * p, -40);
    a.lineTo(W * 0.61 + i * p + 560 * k, H * 0.75);
    a.stroke();
  }
  a.restore();
}
