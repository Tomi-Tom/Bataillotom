/**
 * Point d'entrée temps réel pour l'hébergement en fonctions (Vercel).
 *
 * La plateforme se charge de l'écoute : on exporte le serveur HTTP tel quel,
 * elle lui transmet les requêtes et gère la bascule en WebSocket. Le client
 * vise `/api/socket/socket.io`, préfixe imposé par l'emplacement de ce fichier
 * à la racine (`api/socket.ts`) — convention commune à tout le rack
 * (Lutom, Belotom, MastomMind).
 *
 * En dehors de ce contexte, `packages/server/src/index.ts` ouvre un port
 * classique et sert aussi le client statique.
 */

import { createBataillotomServer } from '../packages/server/src/server.js';

export default createBataillotomServer();
