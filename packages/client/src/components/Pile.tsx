/**
 * Le tas central : les cartes posées, du dessous (index 0) au dessus (dernier).
 *
 * Le dessus est mis en évidence (carte la plus récente), et les 2-4 dernières
 * cartes sont légèrement décalées en éventail pour qu'on repère les
 * déclencheurs (paire, sandwich, suite) au premier coup d'œil. On n'affiche
 * qu'un fenêtre glissante : les cartes plus profondes sont empilées sous un
 * dos, parce qu'elles ne participent plus aux déclencheurs mais comptent
 * pour le total.
 */

import { cardUrl, cardName } from '../lib/cards.js';
import type { Card } from '@bataillotom/engine';

/** Nombre de cartes réelles affichées en éventail (fenêtre des déclencheurs). */
const FAN_WINDOW = 4;

interface PileProps {
  cards: readonly Card[];
  /** Compteur pour relancer l'animation d'arrivée d'une carte (facultatif). */
  actionCount: number;
}

export function Pile({ cards }: PileProps) {
  if (cards.length === 0) {
    return (
      <div className="pile pile--empty" aria-label="Tas vide">
        <span className="pile__placeholder">Tas vide</span>
      </div>
    );
  }

  // Fenêtre glissante : les dernières cartes en éventail, le reste en dos.
  const windowStart = Math.max(0, cards.length - FAN_WINDOW);
  const stacked = cards.slice(0, windowStart);
  const fanned = cards.slice(windowStart);

  return (
    <div className="pile" aria-label={`Tas de ${cards.length} carte${cards.length > 1 ? 's' : ''}`}>
      {/* Compteur du tas, discret. */}
      <span className="pile__count tnum">{cards.length}</span>

      {/* Cartes plus profondes : dos empilés. */}
      {stacked.length > 0 && (
        <div className="pile__stack" aria-hidden="true">
          {stacked.slice(-3).map((_, i) => (
            <div key={i} className="card card-back" style={{ '--stack-i': i } as React.CSSProperties} />
          ))}
        </div>
      )}

      {/* Fenêtre des déclencheurs : cartes en éventail, visage visible. */}
      <div className="pile__fan">
        {fanned.map((card, i) => {
          const isTop = i === fanned.length - 1;
          const offset = i - (fanned.length - 1); // 0 pour le dessus, négatif avant
          return (
            <div
              key={`${windowStart + i}-${card}`}
              className={`card pile__card${isTop ? ' pile__card--top' : ''}`}
              style={{ '--fan-offset': offset } as React.CSSProperties}
            >
              <img
                className="card__art"
                src={cardUrl(card)}
                alt={cardName(card)}
                draggable={false}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
