/**
 * Le bouton de tap — la feature signature de Bataillotom.
 *
 * Sur `mousedown` (pas `click`) pour minimiser la latence du réflexe : un
 * `click` se déclenche au mouseup, ce qui ajoute un délai perceptible entre
 * l'intention et l'envoi. Au réflexe, chaque milliseconde compte, donc on
 * part dès l'appui. `touchstart` est aussi câblé pour le mobile.
 *
 * Le bouton reste cliquable même hors fenêtre de tap : le serveur arbitre
 * (gagnant / trop tard / faux tap → burn). On ne le désactive qu'en fin de
 * partie (`phase === 'over'`) ou si le joueur est éliminé.
 */

import { useStore } from '../lib/store.js';
import type { GameView } from '@bataillotom/engine';

interface TapButtonProps {
  view: GameView;
  seat: number;
}

export function TapButton({ view, seat }: TapButtonProps) {
  const slap = useStore((s) => s.slap);

  const eliminated = view.eliminated[seat] ?? false;
  const gameOver = view.phase === 'over';
  const disabled = eliminated || gameOver;

  const trigger = (event: React.MouseEvent | React.TouchEvent) => {
    // Empêche le focus/scroll et le déclenchement double (mousedown puis click).
    event.preventDefault();
    if (disabled) return;
    slap();
  };

  return (
    <button
      type="button"
      className="tap-button"
      onMouseDown={trigger}
      onTouchStart={trigger}
      disabled={disabled}
      aria-label="Tape sur le tas"
    >
      <span className="tap-button__label">TAP !</span>
    </button>
  );
}
