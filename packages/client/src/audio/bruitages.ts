/**
 * Les bruits de la table — de vrais sons, enregistrés.
 *
 * Kenney (Casino Audio, Impact Sounds) pour les cartes et le bois, Freesound
 * pour les mains, les applaudissements et le feu ; tout est CC0 (voir
 * `public/sounds/LICENCES.md`). Ce module ne dit que *quoi* jouer ; la banque
 * (`banque.ts`) dit *comment*, et `declencheurs.ts` dit *quand*.
 *
 * Chaque geste porte le siège de celui qui le fait : le son vient de sa place
 * autour du tas (panoramique léger), comme à une vraie table.
 */

import { bus, contexte, deverrouiller } from '@tombp/arcade';

import { opponentOrder, seatLayout } from '../lib/table.js';
import { creerBanque, type Banque, type EntreeJournal } from './banque.js';

/** Les flancs à peine écartés : on situe, on ne joue pas au ping-pong. */
const FLANC = 0.45;
const HAUT = 0.25;

/** D'où vient un geste, vu de ma place (même disposition que `SeatStrip`). */
export function panDe(seat: number, mySeat: number | null | undefined, playerCount: number): number {
  if (mySeat === null || mySeat === undefined || seat === mySeat) return 0;
  const layout = seatLayout(opponentOrder(playerCount, mySeat));
  if (layout.left.includes(seat)) return -FLANC;
  if (layout.right.includes(seat)) return FLANC;
  const i = layout.top.indexOf(seat);
  if (i < 0 || layout.top.length < 2) return 0;
  return -HAUT + (2 * HAUT * i) / (layout.top.length - 1);
}

declare global {
  interface Window {
    /** Journal des sons joués, rempli seulement s'il existe (vérification Playwright). */
    __bataillotomSons?: (EntreeJournal & { horodatage: number })[];
  }
}

function baseDesSons(): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
  return `${base.endsWith('/') ? base : `${base}/`}sounds/`;
}

let banque: Banque | null = null;

function laBanque(): Banque {
  banque ??= creerBanque({
    contexte,
    sortie: bus,
    charger: async (url) => {
      const reponse = await fetch(url);
      if (!reponse.ok) throw new Error(`${url} : ${String(reponse.status)}`);
      return reponse.arrayBuffer();
    },
    base: baseDesSons(),
    maintenant: () => performance.now(),
    aleatoire: Math.random,
    differer: (travail) => {
      const ric = (globalThis as { requestIdleCallback?: (f: () => void, o?: object) => void })
        .requestIdleCallback;
      if (ric) ric(travail, { timeout: 1500 });
      else setTimeout(travail, 200);
    },
    journal: (entree) => {
      if (typeof window !== 'undefined' && window.__bataillotomSons) {
        window.__bataillotomSons.push({ ...entree, horodatage: performance.now() });
      }
    },
  });
  return banque;
}

/** Pour les tests : repart d'une banque neuve, ou d'une banque donnée. */
export function remplacerBanque(nouvelle: Banque | null = null): void {
  banque = nouvelle;
}

/**
 * Au premier geste : ouvre le contexte (dans le gestionnaire même, sans rien
 * d'asynchrone avant — iOS l'exige) et lance le chargement.
 */
export function eveillerSons(): void {
  if (!deverrouiller()) return;
  void laBanque().precharger();
}

/**
 * Écoute le premier geste de la page. L'accueil ne charge rien : c'est
 * l'appui, n'importe lequel, qui ouvre la salle.
 */
export function armerPremierGeste(cible: Window = window): void {
  const TYPES = ['pointerdown', 'keydown', 'touchend'] as const;
  const surGeste = (): void => {
    eveillerSons();
    for (const type of TYPES) cible.removeEventListener(type, surGeste, true);
  };
  for (const type of TYPES) cible.addEventListener(type, surGeste, true);
}

/** Une carte touche le tas. `retard` : le temps de vol restant, en secondes. */
export function pose(pan = 0, retard = 0): void {
  laBanque().jouer('pose', { pan, retard });
}

/** Une figure s'abat : le défi commence (ou se relaie). */
export function figure(pan = 0, retard = 0): void {
  laBanque().jouer('figure', { pan, retard });
}

/** Une carte payée au défi, plus légère qu'une pose. */
export function paie(pan = 0, retard = 0): void {
  laBanque().jouer('paie', { pan, retard });
}

/**
 * Le geste de la claque — joué dans le gestionnaire du `pointerdown`, sans
 * attendre personne. Il ne juge pas : c'est la main qui part.
 */
export function geste(): void {
  // Le geste est un vrai geste : il peut réveiller un contexte endormi (iOS
  // après un appel, onglet resté longtemps derrière). Ce son-là se tait alors,
  // le suivant partira.
  const ctx = contexte();
  if (ctx === null || ctx.state !== 'running') {
    eveillerSons();
    return;
  }
  laBanque().jouer('geste');
}

/** La claque gagnante. Sur une grosse pile, le bois lourd sonne avec. */
export function claque(pan = 0, grossePile = false): void {
  const b = laBanque();
  b.jouer('claque', { pan });
  if (grossePile) b.jouer('claque-bois', { pan });
}

/** Une claque pour rien : la carte brûle. */
export function fausseClaque(pan = 0): void {
  laBanque().jouer('fausse-claque', { pan });
}

/** Le tas part chez son gagnant. */
export function ramasse(pan = 0, grossePile = false): void {
  laBanque().jouer(grossePile ? 'ramasse-grosse' : 'ramasse-petite', { pan });
}

export function elimine(pan = 0): void {
  laBanque().jouer('elimine', { pan });
}

/** La table applaudit. Un peu moins fort quand ce n'est pas moi. */
export function victoire(moi: boolean): void {
  laBanque().jouer('victoire', { gainDb: moi ? 0 : -6 });
}

/** Allume ou éteint l'ambiance (elle se télécharge et attend son fichier s'il le faut). */
export function ambiance(active: boolean): void {
  laBanque().ambiance(active);
}
