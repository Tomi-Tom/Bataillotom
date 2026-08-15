/**
 * La bande de verdict : une zone réservée en permanence sous le tas, vide la
 * plupart du temps.
 *
 * Réservée, c'est le mot : le badge, la règle graduée et les messages y
 * apparaissent **sans jamais décaler quoi que ce soit**. L'ancien bandeau de
 * défi poussait le tas vers le bas au moment décisif ; dans un jeu de réflexe,
 * un élément qui bouge sous l'œil pendant une fenêtre de tap est une faute.
 *
 * Quatre issues, quatre retours strictement distincts — c'est la correction la
 * plus importante de cet écran. Avant, « doublé », « trop tard » et « faux
 * tap » partageaient le même badge rouge chiffré, et le joueur ne pouvait rien
 * en apprendre :
 *
 *  - GAGNÉ  ▲ vert, avec son propre temps de réaction ;
 *  - DOUBLÉ ▼ rouge, avec son propre temps de réaction, sans secousse : on n'a
 *    rien perdu, on a été battu ;
 *  - trop tard ● gris translucide, sans secousse, parce que R20 ne punit rien
 *    et qu'on ne punit pas visuellement ce que la règle ne punit pas ;
 *  - FAUX TAP ✕ : la sanction se voit sur les cartes (la carte part aux
 *    brûlées), le badge ne fait que nommer la faute.
 *
 * Chaque verdict porte une **forme** en plus de sa couleur. Un verdict qui
 * n'existe qu'en couleur est un verdict que 8 % des hommes ne lisent pas, dans
 * le jeu où le verdict est toute l'information.
 */

import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';

import {
  RETARD_HOLD_MS,
  RETARD_OUT_MS,
  RETARD_ROLL_MS,
  SPRING,
  TIMELINE_IN_MS,
  TIMELINE_SPAN_MS,
} from '../anim/tokens.js';
import type { VerdictCard } from '../lib/store.js';
import { CountRoll } from './CountRoll.js';

/** Le badge tient 1360 ms en tout, entièrement par-dessus une partie qui a repris. */
const VERDICT_LIFE_MS = RETARD_ROLL_MS + RETARD_HOLD_MS + RETARD_OUT_MS;

export function VerdictLane({ card }: { card: VerdictCard | null }) {
  const [shown, setShown] = useState<VerdictCard | null>(null);

  useEffect(() => {
    if (card === null) return;
    setShown(card);
    const life = card.verdict.outcome === 'trop-tard' ? 760 : VERDICT_LIFE_MS;
    const timer = setTimeout(() => setShown((current) => (current?.id === card.id ? null : current)), life);
    return () => clearTimeout(timer);
  }, [card]);

  return (
    <div className="lane">
      <AnimatePresence mode="popLayout">
        {shown !== null && <VerdictBadge key={shown.id} card={shown} />}
      </AnimatePresence>
    </div>
  );
}

function VerdictBadge({ card }: { card: VerdictCard }) {
  const { verdict, rttMs } = card;
  const ghost = verdict.outcome === 'trop-tard';

  return (
    <motion.div
      className={`verdict verdict--${verdict.outcome}`}
      initial={{ y: 10, opacity: 0, scale: 0.94 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: -6, opacity: 0, scale: 0.96 }}
      transition={ghost ? { duration: 0.18 } : SPRING.badge}
      // Muet pour les lecteurs d'écran : le verdict est énoncé par l'unique
      // région vive de l'application, alimentée par `showVerdict`. Deux régions
      // vives qui se répondent sont pires qu'aucune.
      aria-hidden="true"
    >
      <span className="verdict__shape" aria-hidden="true">
        {verdict.shape}
      </span>
      <span className="verdict__head">{verdict.headline}</span>

      {verdict.reactionMs !== null && (
        <span className="verdict__metric">
          <span className="verdict__metric-label">réaction</span>
          <span className="verdict__metric-value">
            <CountRoll value={Math.round(verdict.reactionMs)} durationMs={RETARD_ROLL_MS} />
            <span className="verdict__unit">ms</span>
          </span>
        </span>
      )}

      {rttMs !== null && (
        <span className="verdict__metric verdict__metric--net">
          <span className="verdict__metric-label">réseau</span>
          <span className="verdict__metric-value tnum">
            {Math.round(rttMs)}
            <span className="verdict__unit">ms</span>
          </span>
        </span>
      )}

      <span className="verdict__detail">{verdict.detail}</span>

      {verdict.reactionMs !== null && (
        <TapTimeline reactionMs={verdict.reactionMs} won={verdict.outcome === 'gagne'} />
      )}
    </motion.div>
  );
}

/**
 * `tap-timeline` — la règle graduée, 500 ms de large.
 *
 * Un chiffre s'oublie ; une marque posée sur une règle laisse une trace, et
 * donne envie de refaire le geste.
 *
 * Ce qu'elle NE montre PAS, et pourquoi : la marque du gagnant. Le serveur
 * arbitre dès le premier tap reçu, si bien que le retard renvoyé aux autres
 * est leur propre temps de réaction et non leur écart au gagnant. Tant qu'une
 * fenêtre de grâce d'arbitrage n'existe pas côté serveur, dessiner une seconde
 * marque reviendrait à inventer une distance. On n'affiche pas un retard qu'on
 * n'a pas mesuré : la règle ne porte donc qu'un geste, le vôtre.
 */
function TapTimeline({ reactionMs, won }: { reactionMs: number; won: boolean }) {
  const ratio = Math.min(1, Math.max(0, reactionMs / TIMELINE_SPAN_MS));
  return (
    <motion.span
      className={`timeline${won ? ' timeline--won' : ''}`}
      initial={{ opacity: 0, scaleX: 0.9 }}
      animate={{ opacity: 1, scaleX: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: TIMELINE_IN_MS / 1000 }}
      aria-hidden="true"
    >
      <span className="timeline__rule" />
      <span className="timeline__mark" style={{ left: `${String(ratio * 100)}%` }} />
      <span className="timeline__zero">0</span>
      <span className="timeline__end">{TIMELINE_SPAN_MS} ms</span>
    </motion.span>
  );
}
