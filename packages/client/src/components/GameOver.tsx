/**
 * L'écran de fin — le seul plein écran autorisé de tout le jeu, et il n'arrive
 * qu'une fois.
 *
 * « Victoire ! / Vous avez ramassé tous les plis » ne donnait aucune raison de
 * rejouer. Un jeu de réflexe se rejoue pour battre son propre chiffre, pas
 * pour gagner une fois de plus — or le seul chiffre que le jeu produisait, le
 * temps de réaction, était jeté à la seconde suivante.
 *
 * Le bilan ne contient que des mesures réelles, prises sur cette machine, tap
 * après tap. Rien n'est estimé, rien n'est arrondi vers le haut.
 *
 * Le décompte automatique retourne la charge de la décision : ne rien faire
 * relance la partie, il faut agir pour partir. C'est ce détail qui transforme
 * une partie en soirée.
 */

import { motion } from 'motion/react';
import { useEffect, useState } from 'react';

import { LienArcade } from '@tombp/arcade';

import { GAME_OVER_MS, GAME_OVER_STAGGER_MS, SPRING } from '../anim/tokens.js';
import { loadBestReaction } from '../lib/identity.js';
import type { Tally } from '../lib/store.js';
import { CountRoll } from './CountRoll.js';

/** Décompte avant la revanche automatique, comme un salon de jeu de tir. */
export const REMATCH_COUNTDOWN_S = 8;

interface GameOverProps {
  youWon: boolean;
  winnerName: string;
  tally: Tally;
  /** Seul l'hôte relance : sinon huit clients demanderaient la même revanche. */
  isHost: boolean;
  onRematch: () => void;
  onLeave: () => void;
}

export function GameOver({
  youWon,
  winnerName,
  tally,
  isHost,
  onRematch,
  onLeave,
}: GameOverProps) {
  const [left, setLeft] = useState(REMATCH_COUNTDOWN_S);
  const [armed, setArmed] = useState(isHost);

  useEffect(() => {
    if (!armed) return;
    if (left <= 0) {
      onRematch();
      setArmed(false);
      return;
    }
    const timer = setTimeout(() => setLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [armed, left, onRematch]);

  const best = tally.reactions.length === 0 ? null : Math.min(...tally.reactions);
  const mean =
    tally.reactions.length === 0
      ? null
      : Math.round(tally.reactions.reduce((sum, value) => sum + value, 0) / tally.reactions.length);
  const allTime = loadBestReaction();

  const figures: { label: string; value: number | null; unit?: string }[] = [
    { label: 'Meilleure réaction', value: best, unit: 'ms' },
    { label: 'Réaction moyenne', value: mean, unit: 'ms' },
    { label: 'Tas raflés', value: tally.pilesWon },
    { label: 'Fois doublé', value: tally.pilesDoubled },
    { label: 'Faux taps', value: tally.falseTaps },
    { label: 'Cartes brûlées', value: tally.cardsBurned },
  ];

  return (
    <motion.div
      className="over"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label="Fin de partie"
    >
      <motion.div
        className="over__card"
        initial={{ y: 40, scale: 0.95 }}
        animate={{ y: 0, scale: 1 }}
        transition={{ ...SPRING.panel, duration: GAME_OVER_MS / 1000 }}
      >
        <p className={`over__title${youWon ? ' over__title--won' : ''}`}>
          {youWon ? 'Vous gagnez' : `${winnerName} gagne`}
        </p>

        <dl className="over__figures">
          {figures.map((figure, index) => (
            <motion.div
              key={figure.label}
              className="over__figure"
              initial={{ y: 10, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: (index * GAME_OVER_STAGGER_MS) / 1000, ...SPRING.badge }}
            >
              <dt className="over__figure-label">{figure.label}</dt>
              <dd className="over__figure-value">
                {figure.value === null ? (
                  <span className="over__figure-empty">—</span>
                ) : (
                  <>
                    <CountRoll value={figure.value} />
                    {figure.unit !== undefined && <span className="over__unit">{figure.unit}</span>}
                  </>
                )}
              </dd>
            </motion.div>
          ))}
        </dl>

        {allTime !== null && (
          <p className="over__record">
            Meilleur temps gardé sur cette machine : <strong className="tnum">{allTime}</strong> ms
          </p>
        )}

        <div className="over__actions">
          <button type="button" onClick={onRematch} className="button button--primary">
            Rejouer{armed && left > 0 ? ` (${String(left)})` : ''}
          </button>
          {armed && (
            <button
              type="button"
              onClick={() => setArmed(false)}
              className="button button--ghost"
            >
              Attendre
            </button>
          )}
          <button type="button" onClick={onLeave} className="button button--ghost">
            Quitter la table
          </button>
          <LienArcade id="TBP-005" />
        </div>
      </motion.div>
    </motion.div>
  );
}
