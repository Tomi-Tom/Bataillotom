/** Le salon local, pour le développement : `PORT` (3005 par défaut). */

import { CHANNEL_PATH } from '@bataillotom/engine';

import { createBataillotomServer } from './server.js';

const port = Number(process.env.PORT ?? 3005);
createBataillotomServer().listen(port, () => {
  console.log(`Le salon de Bataillotom écoute sur ws://localhost:${String(port)}${CHANNEL_PATH}`);
});
