/**
 * La typographie, lue dans la feuille de style.
 *
 * Outfit et JetBrains Mono étaient deux polices neutres et sympathiques :
 * elles n'ont rien à voir avec un comptoir à une heure du matin, et elles
 * étaient livrées en huit fichiers dont six n'étaient jamais employés
 * (208 Kio morts, défaut P2-6 de l'audit). Bebas Neue pour l'enseigne, Inter
 * Tight pour le texte, Space Mono pour les chiffres, Playfair Display pour le
 * rang des cartes — et plus un seul `@fontsource` dans le paquet.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./styles.css', import.meta.url)), 'utf8');
const pkg = readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8');

describe('la typographie', () => {
  it('charge Bebas Neue et Space Mono, pas Outfit/JetBrains en @fontsource', () => {
    expect(css).toContain('Bebas+Neue');
    expect(css).toContain('Space+Mono');
    expect(css).not.toContain("@import '@fontsource");
  });

  it('ne livre plus les 208 Kio de polices mortes (P2-6)', () => {
    expect(pkg).not.toContain('@fontsource');
  });

  it('donne une police d’enseigne au titre et une police de carte au rang', () => {
    expect(css).toContain('--font-display');
    expect(css).toContain('--font-card');
  });
});
