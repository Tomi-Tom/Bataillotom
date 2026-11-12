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
  seatOf,
  TIMELINE_IN_MS,
  TIMELINE_SPAN_MS,
} from '../anim/tokens.js';
import { seatName, type TableVerdictCard, type VerdictCard } from '../lib/store.js';
import { cardsWord } from '../lib/table.js';
import { CountRoll } from './CountRoll.js';

/** Le badge tient 1360 ms en tout, entièrement par-dessus une partie qui a repris. */
const VERDICT_LIFE_MS = RETARD_ROLL_MS + RETARD_HOLD_MS + RETARD_OUT_MS;

export function VerdictLane({
  card,
  table,
  mySeat,
}: {
  card: VerdictCard | null;
  table: TableVerdictCard | null;
  mySeat: number;
}) {
  const [shown, setShown] = useState<VerdictCard | null>(null);
  const [publicShown, setPublicShown] = useState<TableVerdictCard | null>(null);

  useEffect(() => {
    if (card === null) return;
    setShown(card);
    const life = card.verdict.outcome === 'trop-tard' ? 760 : VERDICT_LIFE_MS;
    const timer = setTimeout(() => setShown((current) => (current?.id === card.id ? null : current)), life);
    return () => clearTimeout(timer);
  }, [card]);

  useEffect(() => {
    if (table === null) return;
    // Ce qui me concerne, je le lis dans mon propre verdict, qui arrive avec
    // l'accusé : l'annoncer deux fois ferait clignoter la bande.
    const v = table.verdict;
    if ((v.kind === 'claque' ? v.winner : v.seat) === mySeat) return;
    setPublicShown(table);
    const timer = setTimeout(
      () => setPublicShown((current) => (current?.id === table.id ? null : current)),
      PUBLIC_LIFE_MS,
    );
    return () => clearTimeout(timer);
  }, [table, mySeat]);

  // Mon verdict, quand j'en ai un, passe devant celui de la table : il dit la
  // même chose, avec mon temps de réaction en plus.
  return (
    <div className="lane">
      <AnimatePresence mode="popLayout">
        {shown !== null ? (
          <VerdictBadge key={shown.id} card={shown} />
        ) : publicShown !== null ? (
          <PublicBadge key={`t${String(publicShown.id)}`} card={publicShown} mySeat={mySeat} />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** Le verdict lu par toute la table : court, à la couleur du siège concerné. */
const PUBLIC_LIFE_MS = 1100;

/**
 * Le verdict public (audit table, § 2.4).
 *
 * Seul celui qui avait tapé voyait un verdict ; les autres n'avaient qu'une
 * étoile de 10 px près du compteur du gagnant, et la fausse claque d'un
 * adversaire était invisible. Maintenant : « ▲ Ginette rafle 21 · Marcel
 * +40 ms », « ✕ Marcel tape à faux », « ● Lulu trop tard +120 ms ».
 */
function PublicBadge({ card, mySeat }: { card: TableVerdictCard; mySeat: number }) {
  const v = card.verdict;
  const seat = v.kind === 'claque' ? v.winner : v.seat;
  const identity = seatOf(seat);
  const who = seat === mySeat ? 'Vous' : seatName(seat);
  let shape: string;
  let head: string;
  let detail: string | null = null;
  let tone: string;
  if (v.kind === 'claque') {
    shape = '▲';
    tone = 'gagne';
    head = `${who} ${seat === mySeat ? 'raflez' : 'rafle'} ${cardsWord(v.count)}`;
    const others = v.taps.filter((tap) => tap.seat !== v.winner && tap.ecartMs > 0).slice(0, 3);
    if (others.length > 0) {
      detail = others
        .map((tap) => `${tap.seat === mySeat ? 'vous' : seatName(tap.seat)} +${String(Math.round(tap.ecartMs))} ms`)
        .join(' · ');
    }
  } else if (v.kind === 'faux-tap') {
    shape = '✕';
    tone = 'faux-tap';
    head = `${who} ${seat === mySeat ? 'tapez' : 'tape'} à faux`;
    detail = v.elimine ? 'hors jeu' : v.brule ? 'une carte aux brûlées' : null;
  } else {
    shape = '●';
    tone = 'trop-tard';
    head = `${who} trop tard`;
    detail = v.ecartMs > 0 ? `+${String(Math.round(v.ecartMs))} ms` : null;
  }
  return (
    <motion.div
      className={`verdict verdict--public verdict--${tone}`}
      style={{ '--seat-color': identity.color } as React.CSSProperties}
      initial={{ y: 8, opacity: 0, scale: 0.96 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: -6, opacity: 0 }}
      transition={SPRING.badge}
      aria-hidden="true"
    >
      <span className="verdict__shape">{shape}</span>
      <span className="verdict__head">{head}</span>
      {detail !== null && <span className="verdict__gap">{detail}</span>}
    </motion.div>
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

      {verdict.ecartMs !== null && (
        <span className="verdict__gap tnum">+{Math.round(verdict.ecartMs)} ms</span>
      )}

      <span className="verdict__detail">{verdict.detail}</span>

      {verdict.reactionMs !== null && (
        <TapTimeline
          reactionMs={verdict.reactionMs}
          won={verdict.outcome === 'gagne'}
          winnerMs={verdict.ecartMs === null ? null : Math.max(0, verdict.reactionMs - verdict.ecartMs)}
        />
      )}
    </motion.div>
  );
}

/**
 * `tap-timeline` — la règle graduée, 500 ms de large.
 *
 * Un chiffre s'oublie ; une marque posée sur une règle laisse une trace, et
 * donne envie de refaire le geste. Quand on a été doublé, la marque du
 * gagnant s'y pose aussi, à l'écart que le serveur a mesuré (sa grâce
 * d'arbitrage collecte tous les taps) : « +40 ms » se voit autant qu'il se
 * lit.
 */
function TapTimeline({
  reactionMs,
  won,
  winnerMs,
}: {
  reactionMs: number;
  won: boolean;
  winnerMs: number | null;
}) {
  const at = (ms: number): string => `${String(Math.min(1, Math.max(0, ms / TIMELINE_SPAN_MS)) * 100)}%`;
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
      {winnerMs !== null && <span className="timeline__mark timeline__mark--winner" style={{ left: at(winnerMs) }} />}
      <span className="timeline__mark" style={{ left: at(reactionMs) }} />
      <span className="timeline__zero">0</span>
      <span className="timeline__end">{TIMELINE_SPAN_MS} ms</span>
    </motion.span>
  );
}
