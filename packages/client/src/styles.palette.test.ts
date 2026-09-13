/**
 * La palette, lue dans la feuille de style elle-même.
 *
 * Le jeu se jouait sur un feutre vert de table de bridge — une image de jeu de
 * cartes en général, pas de celui-ci. La bataille corse se joue au comptoir, à
 * une heure du matin : le zinc dans l'ombre, et le néon orange de l'enseigne
 * pour tout accent. Ce test garde la direction : le vert du feutre ne doit
 * plus exister comme fond, le zinc et le néon doivent exister.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./styles.css', import.meta.url)), 'utf8');

describe('la palette (identité « le bar de Corte »)', () => {
  it('ne parle plus du feutre vert', () => {
    expect(css).not.toContain('#08180e');
    expect(css).not.toContain('#1d5734');
  });

  it('porte le zinc et le néon orange', () => {
    expect(css).toContain('#1a1614');
    expect(css).toContain('#e8613c');
  });

  it('ne garde aucune variable de feutre ni d’or', () => {
    expect(css).not.toMatch(/--color-felt-/);
    expect(css).not.toMatch(/--color-gold/);
  });
});
