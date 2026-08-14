/**
 * Le tas central : les cartes posées, du dessous (index 0) au dessus (dernier).
 *
 * Le dessus est mis en évidence (carte la plus récente), et les 2-4 dernières
 * cartes sont légèrement décalées en éventail pour qu'on repère les
 * déclencheurs (paire, sandwich, suite) au premier coup d'œil. On n'affiche
 * qu'un fenêtre glissante : les cartes plus profondes sont empilées sous un
 * dos, parce qu'elles ne participent plus aux déclencheurs mais comptent
 * pour le total.
 *
 * Les cartes brûlées (`burnedCount`) sont rendues en dos empilés à part
 * (anti-fuite : `GameView` n'expose que le compte, pas le contenu). Un faux
 * tap qui brûle une carte produit ainsi un signal visuel : le joueur voit sa
 * carte partir en brûlées.
 */

import { cardUrl, cardName } from '../lib/cards.js';
import type { Card } from '@bataillotom/engine';

/** Nombre de cartes réelles affichées en éventail (fenêtre des déclencheurs). */
const FAN_WINDOW = 4;
/** Nombre max de dos brûlés rendus (au-delà, un badge « +N » prend le relais). */
const MAX_BURNED_RENDERED = 8;

interface PileProps {
  cards: readonly Card[];
  /** Compteur pour relancer l'animation d'arrivée d'une carte (facultatif). */
  actionCount: number;
  /** Nombre de cartes brûlées (opaques — contenu non exposé par GameView). */
  burnedCount: number;
}

export function Pile({ cards, actionCount, burnedCount }: PileProps) {
  if (cards.length === 0 && burnedCount === 0) {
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

  // Dos brûlés : on en rend au plus MAX_BURNED_RENDERED, décalés en arrière-plan
  // du tas. Au-delà, un badge « +N » indique le surplus (on n'empile pas à
  // l'infini — l'UI resterait lisible sur une longue partie).
  const burnedRendered = Math.min(burnedCount, MAX_BURNED_RENDERED);
  const burnedOverflow = burnedCount - burnedRendered;

  return (
    <div className="pile" aria-label={`Tas de ${cards.length} carte${cards.length > 1 ? 's' : ''}`}>
      {/* Compteur du tas, discret. */}
      <span className="pile__count tnum">{cards.length}</span>

      {/* Cartes brûlées : dos empilés en arrière-plan (signal visuel faux tap). */}
      {burnedCount > 0 && (
        <div
          className="pile__burned"
          aria-label={`${burnedCount} carte${burnedCount > 1 ? 's' : ''} brûlée${burnedCount > 1 ? 's' : ''}`}
        >
          {Array.from({ length: burnedRendered }, (_, i) => (
            <div
              key={i}
              className="card card-back pile__burned-card"
              style={{ '--burn-i': i } as React.CSSProperties}
            />
          ))}
          {burnedOverflow > 0 && (
            <span className="pile__burned-overflow tnum">+{burnedOverflow}</span>
          )}
        </div>
      )}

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
          // `actionCount` comme key sur la carte du dessus force son remount à
          // chaque nouvelle carte → l'animation d'arrivée (transition CSS) se
          // rejoue. Les cartes plus profondes gardent une key stable.
          const key = isTop ? `top-${actionCount}` : `${windowStart + i}-${card}`;
          return (
            <div
              key={key}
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
