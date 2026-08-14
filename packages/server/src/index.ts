import { createBataillotomServer } from './server.js';

const httpServer = createBataillotomServer();
const port = Number(process.env.PORT ?? 3005);
httpServer.listen(port, () => {
  console.log(`Bataillotom serveur sur le port ${port}`);
});
