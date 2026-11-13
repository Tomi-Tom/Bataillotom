/**
 * La typographie, lue là où le navigateur la lit vraiment.
 *
 * Outfit et JetBrains Mono étaient deux polices neutres et sympathiques :
 * elles n'ont rien à voir avec un comptoir à une heure du matin, et elles
 * étaient livrées en huit fichiers dont six n'étaient jamais employés
 * (208 Kio morts, défaut P2-6 de l'audit). Bebas Neue pour l'enseigne, Inter
 * Tight pour le texte, Space Mono pour les chiffres, Playfair Display pour le
 * rang des cartes — et plus un seul `@fontsource` dans le paquet.
 *
 * Ce fichier a d'abord lu la feuille de style : il vérifiait que
 * `@import url('https://fonts.googleapis.com/…')` s'y trouvait, et il était
 * vert alors que la production n'a jamais téléchargé une seule des quatre
 * polices. La raison tient en une règle de CSS : un `@import` doit précéder
 * toute règle. `@import 'tailwindcss'` est dépilé **sur place** en milliers de
 * règles par le greffon Vite, si bien que l'`@import` des polices se retrouve
 * après elles ; l'optimiseur le signale (« @import rules must precede all
 * rules ») puis **le supprime**. La feuille livrée ne portait ni `@import` ni
 * `@font-face`, et les quatre familles retombaient sur Impact, system-ui,
 * monospace et Georgia.
 *
 * La leçon est la même que celle de l'audit : on teste l'artefact servi, pas
 * la source. La feuille de polices est donc désormais un `<link>` de
 * `index.html` — que rien ne peut réordonner ni supprimer — et les tests
 * ci-dessous lisent le HTML.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./styles.css', import.meta.url)), 'utf8');
/** La feuille sans ses commentaires : ce que le navigateur exécute vraiment. */
const regles = css.replace(/\/\*[\s\S]*?\*\//g, '');
const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8');
const pkg = readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8');

describe('la typographie', () => {
  it('demande les trois familles du vestiaire depuis le HTML, où rien ne peut les effacer', () => {
    const lien = /<link[^>]+rel="stylesheet"[^>]+href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"/.exec(
      html,
    );
    expect(lien).not.toBeNull();
    const url = lien?.[1] ?? '';
    expect(url).toContain('Graduate');
    expect(url).toContain('Permanent+Marker');
    expect(url).toContain('Public+Sans');
    // Le texte doit exister avant la police : un jeu de réflexe ne s'ouvre pas
    // sur une page blanche.
    expect(url).toContain('display=swap');
  });

  it('ne charge plus aucune police par `@import` dans la feuille (l’optimiseur les jette)', () => {
    expect(regles).not.toContain("@import '@fontsource");
    expect(regles).not.toMatch(/@import\s+url\(/);
  });

  it('ne livre plus les 208 Kio de polices mortes (P2-6)', () => {
    expect(pkg).not.toContain('@fontsource');
  });

  it('donne une police d’enseigne au titre et une police de carte au rang', () => {
    expect(css).toContain('--font-display');
    expect(css).toContain('--font-card');
    expect(css).toContain('--font-marker');
  });
});
