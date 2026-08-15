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
  // Les tests ne touchent que des modules purs — file d'affichage, horloge,
  // routage, calculs de table. Aucun n'a besoin d'un navigateur, ce qui est
  // exactement pourquoi ils ont été extraits là.
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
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
