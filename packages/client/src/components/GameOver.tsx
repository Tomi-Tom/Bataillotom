/**
 * L'écran de fin — le seul plein écran autorisé de tout le jeu, et il n'arrive
 * qu'une fois.
 *
 * « Victoire ! / Vous avez ramassé tous les plis » ne donnait aucune raison de
 * rejouer. Un jeu de réflexe se rejoue pour battre son propre chiffre, pas
 * pour gagner une fois de plus — or le seul chiffre que le jeu produisait, le
 * temps de réaction, était jeté à la seconde suivante.
 *
 * Le gabarit vient désormais du cadre commun (`<EcranFin>`) : verdict, chiffre,
 * trois lignes, puis REJOUER · ARCADE · PARTAGER, dans cet ordre-là dans les
 * onze jeux. Le bilan gardait six chiffres d'égale importance ; l'audit les
 * loue, on les garde tous les six — mais le meilleur temps de réaction, seule
 * vraie raison de refaire le geste, prend la place du chiffre, trois autres
 * remplissent les trois lignes, et les deux qui restent descendent dans le
 * contenu libre que le gabarit réserve au jeu.
 *
 * Le bilan ne contient que des mesures réelles, prises sur cette machine, tap
 * après tap. Rien n'est estimé, rien n'est arrondi vers le haut.
 *
 * Le décompte automatique retourne la charge de la décision : ne rien faire
 * relance la partie, il faut agir pour partir. C'est ce détail qui transforme
 * une partie en soirée. Le libellé de REJOUER appartenant au cadre commun, le
 * décompte s'affiche au-dessus des actions plutôt que dans le bouton.
 */

import { motion } from 'motion/react';
import { useEffect, useState } from 'react';

import { EcranFin, type ActionFin } from '@tombp/arcade';

import { victoire } from '../audio/bruitages.js';
import { GAME_OVER_MS, GAME_OVER_STAGGER_MS, SPRING } from '../anim/tokens.js';
import { loadBestReaction } from '../lib/identity.js';
import type { Tally } from '../lib/store.js';
import { CountRoll } from './CountRoll.js';

/** Décompte avant la revanche automatique, comme un salon de jeu de tir. */
export const REMATCH_COUNTDOWN_S = 8;

interface GameOverProps {
  youWon: boolean;
  winnerName: string;
  /**
   * Partie finie par mort subite (R24 bis) : le paquet du gagnant. Sinon
   * `null` (ou absent) : le gagnant a tout raflé.
   */
  mortSubite?: number | null;
  tally: Tally;
  /** Seul l'hôte relance : sinon huit clients demanderaient la même revanche. */
  isHost: boolean;
  onRematch: () => void;
  onLeave: () => void;
}

export function GameOver({
  youWon,
  winnerName,
  mortSubite = null,
  tally,
  isHost,
  onRematch,
  onLeave,
}: GameOverProps) {
  const [left, setLeft] = useState(REMATCH_COUNTDOWN_S);
  const [armed, setArmed] = useState(isHost);

  // La salle applaudit quand l'écran de fin paraît, pas au battement
  // `game-over` du récit : l'écran suit la vérité et le précède (mesuré en
  // partie : 1,5 s d'avance). Un peu moins fort quand ce n'est pas moi.
  useEffect(() => {
    victoire(youWon);
    // À l'ouverture seulement.
  }, []);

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

  /** Les deux chiffres qui ne tiennent pas dans les trois lignes du gabarit. */
  const restants: { label: string; value: number | null; unit?: string }[] = [
    { label: 'Réaction moyenne', value: mean, unit: 'ms' },
    { label: 'Fois doublé', value: tally.pilesDoubled },
  ];

  /**
   * Les actions propres au jeu, après les trois du cadre.
   *
   * « Attendre » désarme le décompte : elle n'existe donc que tant qu'il
   * tourne, et elle disparaît dès qu'on l'a pressée.
   */
  const actions: ActionFin[] = [
    ...(armed ? [{ libelle: 'ATTENDRE', surClic: () => setArmed(false) }] : []),
    { libelle: 'QUITTER LA TABLE', surClic: onLeave },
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
        className="over__scene"
        initial={{ y: 40, scale: 0.95 }}
        animate={{ y: 0, scale: 1 }}
        transition={{ ...SPRING.panel, duration: GAME_OVER_MS / 1000 }}
      >
        {/* La feuille de match, score final : la même planchette qu'à l'accueil. */}
        <div className="planchette planchette--fin">
          <span className="planchette__pince" aria-hidden="true" />
          <EcranFin
            id="TBP-005"
            verdict={youWon ? 'GAGNÉ' : 'PERDU'}
            // Le vainqueur d'abord. Le meilleur temps tenait la place du chiffre,
            // et « PERDU » puis « 593 ms » en 100 px se lisait « perdu en
            // 593 ms » ; le nom du gagnant tombait en 15 px sous trois lignes
            // (audit table, § 6).
            chiffre={
              mortSubite !== null
                ? youWon
                  ? `Mort subite : votre paquet de ${String(mortSubite)} l’emporte`
                  : `Mort subite : ${winnerName} l’emporte avec ${String(mortSubite)} cartes`
                : youWon
                  ? 'Vous raflez tout'
                  : `${winnerName} rafle tout`
            }
            lignes={[
              best === null ? 'Aucune claque gagnée' : `Votre meilleur temps : ${String(best)} ms`,
              `${String(tally.pilesWon)} tas raflés`,
              `${String(tally.falseTaps)} faux taps · ${String(tally.cardsBurned)} cartes brûlées`,
            ]}
            surRejouer={onRematch}
            actions={actions}
          >
            <dl className="over__figures">
              {restants.map((figure, index) => (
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
                        {figure.unit !== undefined && (
                          <span className="over__unit">{figure.unit}</span>
                        )}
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

            {armed && left > 0 && (
              <p className="over__countdown" role="status">
                Revanche automatique dans <strong className="tnum">{left}</strong>…
              </p>
            )}
          </EcranFin>
        </div>
      </motion.div>
    </motion.div>
  );
}
