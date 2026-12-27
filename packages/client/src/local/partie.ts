/**
 * La partie locale, telle qu'elle est gardée sur ce téléphone.
 *
 * Écrite à chaque coup, relue au retour : un appel, un rechargement, un
 * téléphone qui s'éteint ne perdent rien. Aucune clé du jeu en ligne n'est
 * touchée, et rien ne part ailleurs.
 */

import { createDeck, createGame, createSeededRng, sanitizeOptions, type GameState, type RoomOptions } from '@bataillotom/engine';

import { MAX_NAME_LENGTH } from '../lib/identity.js';

const CLE_PARTIE = 'bataillotom.local.partie';
const CLE_PRENOMS = 'bataillotom.local.prenoms';

export const MIN_LOCAL = 2;
/** Au-delà, chaque camp n'aurait plus la largeur d'une main. */
export const MAX_LOCAL = 4;

/** Ce que chacun retient de la partie. */
export interface Bilan {
  tas: number;
  faux: number;
  /** Sa meilleure réaction, en millisecondes. */
  meilleur: number | null;
}

export interface PartieLocale {
  readonly v: 1;
  readonly prenoms: readonly string[];
  readonly etat: GameState;
  readonly bilans: readonly Bilan[];
}

function lire(cle: string): unknown {
  try {
    const brut = localStorage.getItem(cle);
    return brut === null ? null : (JSON.parse(brut) as unknown);
  } catch {
    return null;
  }
}

function ecrire(cle: string, valeur: unknown): void {
  try {
    localStorage.setItem(cle, JSON.stringify(valeur));
  } catch {
    // Navigation privée ou mémoire pleine : on joue, sans reprise possible.
  }
}

export function nouvellePartie(prenoms: readonly string[], options: RoomOptions, graine: number): PartieLocale {
  return {
    v: 1,
    prenoms: prenoms.map((p, i) => p.trim().slice(0, MAX_NAME_LENGTH) || `Joueur ${String(i + 1)}`),
    etat: createGame({ playerCount: prenoms.length, options, seed: String(graine) }, createSeededRng(graine)),
    bilans: prenoms.map(() => ({ tas: 0, faux: 0, meilleur: null })),
  };
}

/** Les cartes de la partie sont-elles exactement celles du jeu ? */
function jeuComplet(etat: GameState): boolean {
  const cartes = [...etat.hands.flat(), ...etat.pile, ...etat.burned].map(String).sort();
  const attendues = createDeck(etat.options.deuxJeux ? 2 : 1)
    .map(String)
    .sort();
  return cartes.length === attendues.length && cartes.every((c, i) => c === attendues[i]);
}

/** La partie gardée, ou `null` si elle n'existe pas ou ne tient pas debout. */
export function lirePartie(): PartieLocale | null {
  const p = lire(CLE_PARTIE) as Partial<PartieLocale> | null;
  try {
    if (p?.v !== 1 || p.etat === undefined || p.prenoms === undefined || p.bilans === undefined) return null;
    const n = p.etat.playerCount;
    if (n < MIN_LOCAL || n > MAX_LOCAL || p.prenoms.length !== n || p.bilans.length !== n) return null;
    if (p.etat.hands.length !== n || p.etat.eliminated.length !== n || !(p.etat.turn >= 0 && p.etat.turn < n)) return null;
    const etat: GameState = { ...p.etat, options: sanitizeOptions(p.etat.options) };
    return jeuComplet(etat) ? { v: 1, prenoms: p.prenoms, etat, bilans: p.bilans } : null;
  } catch {
    return null;
  }
}

/** Une partie commencée et pas finie : celle qu'on propose de reprendre. */
export function partieEnCours(): PartieLocale | null {
  const p = lirePartie();
  return p === null || p.etat.phase === 'over' ? null : p;
}

export function sauverPartie(partie: PartieLocale): void {
  ecrire(CLE_PARTIE, partie);
}

export function oublierPartie(): void {
  try {
    localStorage.removeItem(CLE_PARTIE);
  } catch {
    // Rien à oublier.
  }
}

/** Les prénoms de la dernière fois, sinon le pseudo du téléphone et une place vide. */
export function lirePrenoms(pseudo: string): string[] {
  const gardes = lire(CLE_PRENOMS);
  if (Array.isArray(gardes) && gardes.length >= MIN_LOCAL && gardes.length <= MAX_LOCAL) {
    return gardes.map((g) => (typeof g === 'string' ? g.slice(0, MAX_NAME_LENGTH) : ''));
  }
  return [pseudo, ''];
}

export function sauverPrenoms(prenoms: readonly string[]): void {
  ecrire(CLE_PRENOMS, prenoms);
}
