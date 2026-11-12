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
 */

import { currentTempo } from '../anim/tokens.js';
import { createDisplayQueue } from './queue.js';
import { useStore } from './store.js';

export const display = createDisplayQueue(
  {
    applyTruth: (view, timing) => useStore.getState().applyTruth(view, timing),
    playBeat: (beat) => useStore.getState().playBeat(beat),
    setLagging: (lagging) => useStore.getState().setLagging(lagging),
  },
  { tempo: currentTempo() },
);
