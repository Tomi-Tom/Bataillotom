/**
 * La palette, lue dans la feuille de style elle-même.
 *
 * Direction « Le Vestiaire » (choix de Tom, 13 nov.) : le tableau tactique
 * blanc, le feutre bleu et le feutre rouge du coach, le plot orange, le
 * carton jaune. Le zinc et le néon du bar sont partis, le feutre vert de
 * table de bridge ne revient pas.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./styles.css', import.meta.url)), 'utf8').toLowerCase();

describe('la palette (identité « Le Vestiaire »)', () => {
  it('porte les encres du tableau tactique', () => {
    for (const encre of ['#eef0ec', '#1f4fa0', '#c7322b', '#d9dcd3', '#e8742a', '#f4c21b']) {
      expect(css).toContain(encre);
    }
  });

  it('ne parle plus du feutre vert ni du zinc du bar', () => {
    expect(css).not.toContain('#08180e');
    expect(css).not.toContain('#1a1614');
    expect(css).not.toMatch(/--color-felt-/);
    expect(css).not.toMatch(/--color-zinc-/);
  });
});
