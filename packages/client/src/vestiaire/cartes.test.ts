// @vitest-environment jsdom
/**
 * Les 32 faces et le dos : des documents SVG valides, que le navigateur
 * acceptera en image. Une face cassée ne se voit qu'à l'écran — d'où ce test.
 */
import { describe, expect, it } from 'vitest';

import type { Card } from '@bataillotom/engine';

import { dosSvg, faceSvg, faceUrl } from './cartes.js';

const CARTES = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'].flatMap((r) => ['S', 'H', 'D', 'C'].map((s) => `${r}${s}` as Card));

describe('les cartes du vestiaire', () => {
  it('dessine 32 faces valides, toutes différentes', () => {
    const vues = new Set<string>();
    for (const carte of CARTES) {
      const svg = faceSvg(carte);
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(doc.querySelector('parsererror'), carte).toBeNull();
      vues.add(svg);
    }
    expect(vues.size).toBe(32);
  });

  it('dessine un dos valide', () => {
    const doc = new DOMParser().parseFromString(dosSvg(), 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
  });

  it('calcule l’URL d’une face une seule fois', () => {
    expect(faceUrl('QH')).toBe(faceUrl('QH'));
    expect(faceUrl('QH').startsWith('data:image/svg+xml')).toBe(true);
  });
});
