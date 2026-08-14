/**
 * Bandeau de défi — affiché quand un joueur pose une figure (J/Q/K/A) et que
 * l'option `figuresPaient` est active.
 *
 * Le défi : le joueur suivant doit poser 4/3/2/1 cartes sans tomber sur une
 * figure, sinon la pile revient au poseur. Affiche le rang de la figure, les
 * tentatives restantes et qui est défié.
 */

import type { GameView, Rank } from '@bataillotom/engine';

interface DefiBannerProps {
  view: GameView;
  seat: number;
}

const RANK_WORDS: Record<Rank, string> = {
  '7': '7',
  '8': '8',
  '9': '9',
  '10': '10',
  J: 'Valet',
  Q: 'Dame',
  K: 'Roi',
  A: 'As',
};

export function DefiBanner({ view, seat }: DefiBannerProps) {
  if (view.phase !== 'defi') return null;

  const challenger = view.challenger;
  const defiSeat = view.defiSeat;
  const triesLeft = view.defiTriesLeft;
  const rank = view.defiRank;

  const isDefier = defiSeat === seat;

  return (
    <div className="defi-banner" role="status">
      <span className="defi-banner__icon">⚔</span>
      <div className="defi-banner__body">
        <span className="defi-banner__title">
          DÉFI — {rank !== null ? RANK_WORDS[rank] : 'figure'} posé
          {challenger !== null ? ` par J${challenger + 1}` : ''}
        </span>
        <span className="defi-banner__detail">
          {isDefier ? (
            <>C'est à vous de répondre — <strong>{triesLeft}</strong> essai{triesLeft > 1 ? 's' : ''} restant{triesLeft > 1 ? 's' : ''}</>
          ) : defiSeat !== null ? (
            <>J{defiSeat + 1} répond — <strong>{triesLeft}</strong> essai{triesLeft > 1 ? 's' : ''} restant{triesLeft > 1 ? 's' : ''}</>
          ) : null}
        </span>
      </div>
    </div>
  );
}
