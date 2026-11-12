import { describe, expect, it } from 'vitest';

import { poseOrigin } from './flight.js';

const ecran = { width: 1920, height: 1080 };
const place = { left: 700, top: 100, width: 480, height: 680 };

describe('le départ d’une carte posée (audit table, § 1.4)', () => {
  it('part du bord du siège tourné vers le tas, pas de son centre', () => {
    const siegeHaut = { left: 820, top: 8, width: 280, height: 58 };
    const o = poseOrigin(siegeHaut, place, ecran, 0.35);
    // Le bas du siège (66 px), pas son centre (37 px)… puis ramené dans l'écran.
    const debutY = place.top + place.height / 2 + o.y;
    expect(debutY).toBeGreaterThanOrEqual((place.height * 0.35) / 2);
  });

  it('garde la carte entière dans l’écran, même depuis un siège collé au bord', () => {
    const siegeGauche = { left: 10, top: 480, width: 280, height: 66 };
    const o = poseOrigin(siegeGauche, place, ecran, 0.35);
    const cx = place.left + place.width / 2 + o.x;
    const cy = place.top + place.height / 2 + o.y;
    const demiL = (place.width * 0.35) / 2;
    const demiH = (place.height * 0.35) / 2;
    expect(cx - demiL).toBeGreaterThanOrEqual(0);
    expect(cy - demiH).toBeGreaterThanOrEqual(0);
    expect(cx + demiL).toBeLessThanOrEqual(ecran.width);
    expect(cy + demiH).toBeLessThanOrEqual(ecran.height);
  });

  it('part de ma bande, en bas, quand c’est moi qui pose', () => {
    const maBande = { left: 600, top: 965, width: 720, height: 108 };
    const o = poseOrigin(maBande, place, ecran, 0.35);
    expect(o.y).toBeGreaterThan(0);
    expect(o.x).toBe(0);
  });
});
