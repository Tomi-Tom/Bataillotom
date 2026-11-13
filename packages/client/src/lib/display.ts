/**
 * La file d'affichage de l'application : une seule, pour toute sa vie.
 *
 * La recréer ramènerait la table au présent d'un coup, au milieu d'un récit.
 * Elle vit ici, hors de React, parce que trois chemins y versent la vérité —
 * les messages du serveur, les accusés d'entrée et de revanche, la graine
 * d'audit — et qu'un seul d'entre eux passait par la file : les deux autres
 * recalaient la scène dans son dos.
 *
 * Le tempo est lu une fois : `prefers-reduced-motion` divise le temps par
 * quatre sans jamais supprimer d'étape.
 *
 * Les bruitages du récit partent d'ici, au battement même qui montre
 * l'évènement (`audio/declencheurs.ts`) : le son et l'image ont la même
 * horloge. Un battement de rattrapage se montre sans sonner.
 */

import { currentTempo, prefersReducedMotion } from '../anim/tokens.js';
import { sonsDuBattement } from '../audio/declencheurs.js';
import { createDisplayQueue } from './queue.js';
import { useStore } from './store.js';

export const display = createDisplayQueue(
  {
    applyTruth: (view, timing) => useStore.getState().applyTruth(view, timing),
    playBeat: (beat, rattrapage = false) => {
      const avant = useStore.getState();
      avant.playBeat(beat);
      if (rattrapage || beat.event === null) return;
      sonsDuBattement(beat.event, {
        mySeat: avant.seat,
        playerCount: avant.view?.playerCount ?? 0,
        options: avant.view?.options ?? null,
        avant: avant.stage,
        reduit: prefersReducedMotion(),
        maintenant: performance.now(),
      });
    },
    setLagging: (lagging) => useStore.getState().setLagging(lagging),
  },
  { tempo: currentTempo() },
);
