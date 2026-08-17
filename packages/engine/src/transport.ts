/**
 * Le cadrage des messages du canal temps réel.
 *
 * Socket.IO apportait ce cadrage sans qu'on y pense : un nom d'évènement, une
 * charge utile, et un accusé corrélé à la demande. Il ne tourne pas sur un
 * Worker, alors que le WebSocket natif existe partout — y compris là où aucune
 * durée maximale n'est imposée à une connexion. Or Bataillotom se joue au
 * doigt : une partie coupée net à trois cents secondes, dans un jeu de réflexe,
 * est plus brutale qu'ailleurs. Ce fichier est le strict nécessaire pour se
 * passer de Socket.IO.
 *
 * Trois cadres suffisent à toute la conversation :
 *
 * - `req` — le client demande, avec ou sans réponse attendue ;
 * - `ack` — le serveur répond à une demande précise, par son numéro ;
 * - `ev`  — le serveur pousse, sans qu'on lui ait rien demandé.
 *
 * **Tout ce qui traverse ces fonctions vient du réseau.** On ne fait donc
 * jamais confiance à la forme reçue : le décodage rend `null` plutôt que de
 * laisser passer un objet à moitié valide.
 */

import type { ChannelAck } from './protocol.js';

/**
 * Numéro réservé aux demandes qui n'attendent rien en retour.
 *
 * Trois évènements du protocole n'ont pas d'accusé — `room:ready`,
 * `room:leave` et `game:pose`, dont le résultat arrive par `game:event`. Sans
 * ce numéro convenu, le client leur ouvrirait une attente que personne ne
 * viendrait jamais refermer : une entrée par pose, sur toute une partie.
 */
export const NO_ACK = 0;

/** Une demande du client. Numérotée, elle attend l'accusé du même numéro. */
export interface RequestFrame {
  t: 'req';
  /** Numéro de corrélation, croissant et propre à une connexion. */
  id: number;
  e: string;
  d: unknown;
}

/** La réponse du serveur à une demande. */
export interface AckFrame {
  t: 'ack';
  id: number;
  r: ChannelAck;
}

/**
 * Un message poussé par le serveur.
 *
 * Le nom reste libre : chaque jeu a les siens, et le cadrage n'a pas à les
 * connaître. On vérifie seulement qu'il y en a un.
 */
export interface EventFrame {
  t: 'ev';
  e: string;
  d: unknown;
}

export type ClientFrame = RequestFrame;
export type ServerFrame = AckFrame | EventFrame;

/** Vrai quand la demande ne veut pas de réponse. */
export function isNotify(frame: ClientFrame): boolean {
  return frame.id === NO_ACK;
}

/**
 * Taille maximale d'un message, en octets.
 *
 * Alignée sur le `maxHttpBufferSize` que le serveur Socket.IO imposait déjà :
 * la bascule de transport ne doit pas relâcher une garde. Un cadre plus gros
 * est rejeté **avant analyse** — refuser après avoir parcouru dix mégaoctets de
 * JSON, c'est offrir la dépense à l'attaquant.
 */
export const MAX_FRAME_BYTES = 16 * 1024;

export function encodeFrame(frame: ClientFrame | ServerFrame): string {
  return JSON.stringify(frame);
}

/** Un objet, et rien d'autre : ni tableau, ni `null`. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Un numéro de corrélation utilisable : entier, fini, positif ou nul. */
function isCorrelation(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Le JSON d'un message reçu, ou `null` si l'on n'en veut pas. */
function parse(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string') return null;
  if (raw.length > MAX_FRAME_BYTES) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * La forme d'un accusé, vérifiée avant d'être crue.
 *
 * Les accusés de Bataillotom portent leurs champs à plat — `won`, `retard`,
 * `waitedMs`, `view`… — et non sous un `data`. On ne valide donc que le
 * discriminant et, pour un refus, la présence d'un motif lisible : le reste
 * appartient à l'appelant, qui seul sait ce qu'il a demandé.
 */
function isAck(value: unknown): value is ChannelAck {
  if (!isRecord(value)) return false;
  if (value.ok === true) return true;
  return value.ok === false && typeof value.error === 'string';
}

export function decodeClientFrame(raw: unknown): ClientFrame | null {
  const frame = parse(raw);
  if (!frame || frame.t !== 'req') return null;
  if (!isCorrelation(frame.id) || !isName(frame.e)) return null;
  return { t: 'req', id: frame.id, e: frame.e, d: frame.d };
}

export function decodeServerFrame(raw: unknown): ServerFrame | null {
  const frame = parse(raw);
  if (!frame) return null;

  if (frame.t === 'ack') {
    if (!isCorrelation(frame.id) || !isAck(frame.r)) return null;
    return { t: 'ack', id: frame.id, r: frame.r };
  }

  if (frame.t === 'ev') {
    if (!isName(frame.e)) return null;
    return { t: 'ev', e: frame.e, d: frame.d };
  }

  return null;
}
