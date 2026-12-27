/**
 * Le bouton « retour » du téléphone ferme le panneau ouvert.
 *
 * Chaque panneau pose une entrée d'historique à son ouverture. S'il se ferme
 * autrement que par « retour », il la retire lui-même — un instant plus tard,
 * pour qu'un panneau qui en remplace un autre (le menu, puis une feuille)
 * reprenne l'entrée au lieu d'en empiler une seconde.
 */

import { useEffect, useRef } from 'react';

const MARQUE = 'panneau';
let retrait: ReturnType<typeof setTimeout> | null = null;

const marquee = (): boolean =>
  (history.state as Record<string, unknown> | null)?.[MARQUE] === true;

export function useRetour(ouvert: boolean, fermer: () => void): void {
  const derniere = useRef(fermer);
  derniere.current = fermer;

  useEffect(() => {
    if (!ouvert) return;
    if (retrait !== null) {
      clearTimeout(retrait);
      retrait = null;
    }
    if (!marquee()) history.pushState({ [MARQUE]: true }, '');
    const surRetour = (): void => {
      if (!marquee()) derniere.current();
    };
    window.addEventListener('popstate', surRetour);
    return () => {
      window.removeEventListener('popstate', surRetour);
      retrait = setTimeout(() => {
        retrait = null;
        if (marquee()) history.back();
      }, 30);
    };
  }, [ouvert]);
}
