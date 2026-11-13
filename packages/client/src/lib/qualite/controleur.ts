/**
 * Le contrôleur de qualité : estimation, sonde, surveillance, choix du joueur.
 *
 * Il publie deux attributs sur la racine du document, lus par la feuille de
 * style et par les couches de rendu :
 *
 * - `data-palier` : `bas` | `moyen` | `haut` ;
 * - `data-mouvement` : `plein` | `reduit` — un axe à part, indépendant du
 *   palier : on peut être en « Splendide » sans mouvement.
 *
 * Tout ce qui touche au navigateur est injectable (horloge d'images, stockage,
 * `matchMedia`), pour que la logique se teste sans lui.
 */

import { estimer, lireSignaux, type Signaux } from './estimation.js';
import { descendre, estPalier, monter, type Choix, type Palier } from './paliers.js';
import { frequence, IMAGES_SONDE, Surveillance, verdictSonde } from './sonde.js';

/** Une clé partagée entre les jeux de la collection (même origine). */
export const CLE = 'arcade.quality.v1';
const TRENTE_JOURS = 30 * 24 * 3600 * 1000;

export type Mouvement = 'plein' | 'reduit';

export interface EtatQualite {
  palier: Palier;
  choix: Choix;
  mouvement: Mouvement;
  /** D'où vient le palier en vigueur : utile pour comprendre une mesure. */
  source: 'estimation' | 'memoire' | 'sonde' | 'surveillance' | 'joueur';
  /** Fréquence de l'écran relevée par la sonde, en Hz. */
  hz: number | null;
}

interface Memoire {
  tier: Palier;
  forced: boolean;
  at: number;
  ua: string;
}

export interface Dependances {
  racine?: HTMLElement | null;
  stockage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** Prochaine image : `requestAnimationFrame` en vrai. */
  image?: (cb: (t: number) => void) => number;
  annulerImage?: (id: number) => void;
  maintenant?: () => number;
  signaux?: () => Signaux;
  mouvementReduit?: () => { matches: boolean; addEventListener?: MediaQueryList['addEventListener'] } | null;
  /** Vrai quand rien d'important ne bouge : pas de carte en vol, pas de pli ramassé. */
  estCalme?: () => boolean;
  agent?: string;
  /** Attente avant la sonde : le décor se cuit pendant ce temps. */
  delaiSondeMs?: number;
  minuteur?: (fn: () => void, ms: number) => unknown;
  cache?: () => boolean;
}

export type Qualite = ReturnType<typeof creerQualite>;

export function creerQualite(dep: Dependances = {}) {
  const racine = dep.racine === undefined ? globalThis.document?.documentElement ?? null : dep.racine;
  const stockage = dep.stockage === undefined ? sansErreur(() => globalThis.localStorage) : dep.stockage;
  const image = dep.image ?? ((cb: (t: number) => void) => requestAnimationFrame(cb));
  const annulerImage = dep.annulerImage ?? ((id: number) => cancelAnimationFrame(id));
  const maintenant = dep.maintenant ?? (() => Date.now());
  const agent = dep.agent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const estCalme = dep.estCalme ?? (() => true);
  const minuteur = dep.minuteur ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cache = dep.cache ?? (() => typeof document !== 'undefined' && document.hidden);
  const media =
    dep.mouvementReduit === undefined
      ? sansErreur(() => matchMedia('(prefers-reduced-motion: reduce)'))
      : dep.mouvementReduit();

  const memoire = lireMemoire();
  const choixInitial: Choix = memoire?.forced ? memoire.tier : 'auto';
  let depart: Palier;
  let source: EtatQualite['source'];
  if (memoire?.forced) {
    depart = memoire.tier;
    source = 'joueur';
  } else if (memoire && memoire.ua === agent && maintenant() - memoire.at < TRENTE_JOURS) {
    depart = memoire.tier;
    source = 'memoire';
  } else {
    depart = estimer((dep.signaux ?? lireSignaux)());
    source = 'estimation';
  }

  let etat: EtatQualite = {
    palier: depart,
    choix: choixInitial,
    mouvement: media?.matches ? 'reduit' : 'plein',
    source,
    hz: null,
  };
  /** Palier voulu par l'automatique, en attente d'un moment calme. */
  let enAttente: { palier: Palier; source: EtatQualite['source'] } | null = null;
  const abonnes = new Set<() => void>();
  const surveillance = new Surveillance();
  let boucle: number | null = null;
  let actif = false;

  publier();
  media?.addEventListener?.('change', (event: MediaQueryListEvent) => {
    changer({ mouvement: event.matches ? 'reduit' : 'plein' });
  });

  function publier(): void {
    if (!racine) return;
    racine.dataset.palier = etat.palier;
    racine.dataset.mouvement = etat.mouvement;
  }

  function changer(partiel: Partial<EtatQualite>): void {
    etat = { ...etat, ...partiel };
    publier();
    for (const f of abonnes) f();
  }

  function lireMemoire(): Memoire | null {
    try {
      const brut = stockage?.getItem(CLE);
      if (!brut) return null;
      const m = JSON.parse(brut) as Partial<Memoire>;
      if (!estPalier(m.tier)) return null;
      return { tier: m.tier, forced: m.forced === true, at: Number(m.at) || 0, ua: String(m.ua ?? '') };
    } catch {
      return null;
    }
  }

  function retenir(palier: Palier, forced: boolean): void {
    try {
      stockage?.setItem(CLE, JSON.stringify({ tier: palier, forced, at: maintenant(), ua: agent }));
    } catch {
      // Navigation privée : le palier sera réestimé à la prochaine visite.
    }
  }

  /** L'automatique propose ; le changement attend que la table soit calme. */
  function proposer(palier: Palier, origine: EtatQualite['source']): void {
    if (etat.choix !== 'auto' || palier === etat.palier) return;
    enAttente = { palier, source: origine };
    essayerAppliquer();
  }

  function essayerAppliquer(): void {
    if (!enAttente) return;
    if (etat.choix !== 'auto') {
      enAttente = null;
      return;
    }
    if (!estCalme()) {
      minuteur(essayerAppliquer, 400);
      return;
    }
    const { palier, source: origine } = enAttente;
    enAttente = null;
    surveillance.oublier();
    retenir(palier, false);
    changer({ palier, source: origine });
  }

  function sonder(): void {
    const deltas: number[] = [];
    let precedent: number | null = null;
    const pas = (t: number) => {
      if (!actif) return;
      if (precedent !== null) deltas.push(t - precedent);
      precedent = t;
      if (deltas.length < IMAGES_SONDE) {
        boucle = image(pas);
        return;
      }
      const hz = frequence(deltas);
      changer({ hz });
      const verdict = verdictSonde(deltas, hz, etat.palier);
      // La sonde ne fait que descendre : remonter est l'affaire de la
      // surveillance, après plusieurs secondes fluides.
      if (verdict !== etat.palier) proposer(verdict, 'sonde');
      else if (etat.source === 'estimation') retenir(etat.palier, false);
      surveiller();
    };
    boucle = image(pas);
  }

  function surveiller(): void {
    let precedent: number | null = null;
    const pas = (t: number) => {
      if (!actif || etat.choix !== 'auto') {
        boucle = null;
        return;
      }
      const dt = precedent === null ? 0 : t - precedent;
      precedent = t;
      if (!cache() && etat.choix === 'auto' && !enAttente) {
        const d = surveillance.image(dt, etat.palier !== 'bas', etat.palier !== 'haut');
        if (d === 'descendre') proposer(descendre(etat.palier), 'surveillance');
        if (d === 'monter') proposer(monter(etat.palier), 'surveillance');
      }
      boucle = image(pas);
    };
    boucle = image(pas);
  }

  return {
    etat: (): EtatQualite => etat,
    abonner(f: () => void): () => void {
      abonnes.add(f);
      return () => abonnes.delete(f);
    },
    /**
     * Le choix du joueur prime toujours, et s'applique tout de suite : il le
     * fait depuis un menu, la table est à l'arrêt.
     */
    choisir(choix: Choix): void {
      enAttente = null;
      surveillance.oublier();
      if (choix === 'auto') {
        retenir(etat.palier, false);
        changer({ choix, source: 'joueur' });
        if (actif && boucle === null) surveiller();
        return;
      }
      // Un palier imposé n'a plus besoin d'être surveillé.
      if (boucle !== null) annulerImage(boucle);
      boucle = null;
      retenir(choix, true);
      changer({ choix, palier: choix, source: 'joueur' });
    },
    /** Lance la sonde puis la surveillance. Sans effet si le joueur a choisi. */
    demarrer(): void {
      if (actif) return;
      actif = true;
      if (etat.choix !== 'auto') return;
      minuteur(() => actif && sonder(), dep.delaiSondeMs ?? 1500);
    },
    arreter(): void {
      actif = false;
      if (boucle !== null) annulerImage(boucle);
      boucle = null;
    },
  };
}

function sansErreur<T>(f: () => T): T | null {
  try {
    return f() ?? null;
  } catch {
    return null;
  }
}
