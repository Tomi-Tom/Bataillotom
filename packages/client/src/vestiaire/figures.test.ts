// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { FIGURE_NAMES, figureSvg, type FigureRank, type FigureSuit } from './figures';

const RANGS: FigureRank[] = ['J', 'Q', 'K'];
const ENSEIGNES: FigureSuit[] = ['S', 'H', 'D', 'C'];
const TOUTES = RANGS.flatMap((r) => ENSEIGNES.map((s) => [r, s] as const));

describe('figures du Vestiaire', () => {
  it.each(TOUTES)('%s%s : document SVG valide, bon viewBox, porte son nom', (r, s) => {
    const svg = figureSvg(r, s);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    const racine = doc.documentElement;
    expect(racine.tagName).toBe('svg');
    expect(racine.getAttribute('xmlns')).toBe('http://www.w3.org/2000/svg');
    expect(racine.getAttribute('viewBox')).toBe('0 0 90 178');
    expect(racine.textContent).toContain(FIGURE_NAMES[r][s]);
    // chargé comme image : rien d'externe
    expect(svg).not.toMatch(/var\(--|@import|url\((?!#)/);
    // identifiants uniques dans le document, et toute référence interne résolue
    const ids = [...doc.querySelectorAll('[id]')].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [, ref] of svg.matchAll(/(?:url\(#|href="#)([^)"]+)/g)) expect(ids).toContain(ref);
    expect(svg.length).toBeLessThan(6000);
  });

  it('les douze figures sont distinctes', () => {
    const toutes = TOUTES.map(([r, s]) => figureSvg(r, s));
    expect(new Set(toutes).size).toBe(12);
  });

  it('les douze noms sont ceux du portrait de Paris', () => {
    expect(Object.values(FIGURE_NAMES).flatMap((e) => Object.values(e)).sort()).toEqual(
      ['ALEXANDRE', 'ARGINE', 'CHARLES', 'CÉSAR', 'DAVID', 'HECTOR', 'JUDITH', 'LA HIRE', 'LANCELOT', 'OGIER', 'PALLAS', 'RACHEL'].sort(),
    );
  });
});
