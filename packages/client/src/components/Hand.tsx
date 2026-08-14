/**
 * La main du joueur : compte + dos empilés (la bataille corse se joue face
 * cachée, on ne choisit pas de carte — on pose la carte du dessus).
 *
 * Un bouton « Poser » déclenche l'action `pose` quand c'est le tour du joueur
 * (`view.turn === seat` et `view.phase` ∈ {pose, defi}). Le client est muet :
 * la légalité est arbitrée côté serveur.
 */

import { useStore } from '../lib/store.js';
import type { GameView } from '@bataillotom/engine';

interface HandProps {
  view: GameView;
  seat: number;
}

export function Hand({ view, seat }: HandProps) {
  const pose = useStore((s) => s.pose);
  const syncing = !useStore((s) => s.connected);

  const count = view.myHand.length;
  const myTurn = view.turn === seat && (view.phase === 'pose' || view.phase === 'defi');
  const eliminated = view.eliminated[seat] ?? false;
  const canPose = myTurn && count > 0 && !eliminated && !syncing;

  return (
    <div className="hand">
      <div className="hand__cards" aria-label={`Votre main : ${count} carte${count > 1 ? 's' : ''}`}>
        {count === 0 ? (
          <div className="hand__empty">Main vide</div>
        ) : (
          // Dos empilés : on en montre au plus 5, le reste implicite.
          Array.from({ length: Math.min(count, 5) }).map((_, i) => (
            <div
              key={i}
              className="card card-back hand__card"
              style={{ '--hand-i': i } as React.CSSProperties}
            />
          ))
        )}
      </div>

      <div className="hand__footer">
        <span className="hand__count tnum">{count}</span>
        <span className="hand__label">carte{count > 1 ? 's' : ''} en main</span>
        {eliminated && <span className="hand__eliminated">ÉLIMINÉ</span>}
      </div>

      <button
        type="button"
        className="pose-button"
        onClick={() => pose()}
        disabled={!canPose}
      >
        Poser
      </button>
    </div>
  );
}
