/**
 * Ce que le paquet serveur offre à qui veut l'héberger.
 *
 * Séparé de `index.ts`, qui lance un processus : un Worker n'ouvre pas de port,
 * il importe ces pièces et les branche à son propre transport. Rien ici ne
 * dépend d'Express, de Socket.IO ni d'un serveur HTTP — c'est la condition pour
 * que le même câblage serve les deux hébergements sans se dédoubler.
 */

export { ChannelIO, type ChannelSession, type ChannelSocket, type ShimSocket } from './channel-io.js';
export { attachGame, originOf, type MinimalIO } from './app.js';
export { RoomManager, Room } from './rooms.js';
