import { fileURLToPath, URL } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
// `vitest/config` plutôt que `vite` : c'est le seul `defineConfig` qui type le
// bloc `test`, et la configuration de build reste identique.
import { defineConfig } from 'vitest/config';

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@bataillotom/engine': resolve('../engine/src/index.ts'),
      '@': resolve('./src'),
    },
  },
  // La majorité des tests ne touchent que des modules purs — file
  // d'affichage, horloge, routage, calculs de table — et n'ont besoin d'aucun
  // navigateur : `environment` reste `node` par défaut. Les rares tests qui
  // montent un composant (`*.render.test.tsx`, ou tout `.test.tsx`) basculent
  // eux-mêmes en jsdom via le pragma `// @vitest-environment jsdom` en tête
  // de fichier — pas besoin d'imposer jsdom aux 300+ tests purs pour les 5 %
  // qui en ont besoin.
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    // Ce que jsdom ne sait pas faire et que l'application fait quand même :
    // le fichier pose les doublures qui manquent, et se tait en `node`.
    setupFiles: ['./src/test-setup.ts'],
    server: {
      deps: {
        // Le `dist/` de `@tombp/arcade` 0.1.0 importe ses modules sans
        // extension (`./fiches`) : Vite le résout au build, mais Node — qui
        // charge les `node_modules` externalisés des tests — ne le fait pas.
        // On le fait donc passer par Vite ici aussi. À retirer quand le paquet
        // publié écrira ses extensions.
        inline: ['@tombp/arcade'],
      },
    },
  },
  server: {
    // Écoute sur toutes les interfaces : en développement, on veut pouvoir
    // ouvrir la table depuis un téléphone du même réseau.
    host: true,
    port: 5175,
    proxy: {
      '/socket.io': {
        target: 'http://localhost:3005',
        ws: true,
      },
    },
  },
});
