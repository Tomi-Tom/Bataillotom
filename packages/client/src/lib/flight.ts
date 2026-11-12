/**
 * La géométrie des cartes en vol, sans React.
 *
 * Une carte posée partait du CENTRE du siège, à l'échelle 0,86 d'une carte de
 * 520 px : depuis un siège du haut, elle commençait à y = −284 px, aux deux
 * tiers hors de l'écran (audit table, § 1.4). Elle part maintenant du BORD du
 * siège tourné vers le tas, petite, et toujours entièrement dans l'écran.
 */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

const center = (box: Box): Point => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 });

const clamp = (value: number, min: number, max: number): number =>
  max < min ? (min + max) / 2 : Math.min(max, Math.max(min, value));

/**
 * Le point de départ d'une carte posée, en décalage depuis le centre de sa
 * place sur le tas.
 *
 * - le point du siège le plus proche du tas (son bord, pas son centre) ;
 * - ramené pour que la carte, à l'échelle `scale`, tienne entière dans la
 *   fenêtre `viewport`.
 */
export function poseOrigin(seat: Box, slot: Box, viewport: { width: number; height: number }, scale: number): Point {
  const target = center(slot);
  const edge = {
    x: clamp(target.x, seat.left, seat.left + seat.width),
    y: clamp(target.y, seat.top, seat.top + seat.height),
  };
  // Une marge pour l'inclinaison de départ (12°) et la première image du
  // trajet, déjà un peu plus grande : sans elle, ma propre carte dépassait
  // le bas de l'écran de quelques pixels.
  const halfW = (slot.width * scale * 1.3) / 2 + 6;
  const halfH = (slot.height * scale * 1.3) / 2 + 6;
  const start = {
    x: clamp(edge.x, halfW, viewport.width - halfW),
    y: clamp(edge.y, halfH, viewport.height - halfH),
  };
  return { x: start.x - target.x, y: start.y - target.y };
}

/** Du centre de `from` au centre de `to`. */
export function between(from: Box, to: Box): Point {
  const a = center(from);
  const b = center(to);
  return { x: b.x - a.x, y: b.y - a.y };
}
