/**
 * Les adversaires, assis autour du tas.
 *
 * Sur un écran de bureau, trois côtés : le flanc gauche, le haut, le flanc
 * droit (`seatLayout`). La rangée unique d'avant cachait deux sièges sur sept
 * à huit joueurs, sans barre ni indice (audit table, § 4.3). Au téléphone, les
 * trois côtés se replient en rangées compactes, dans l'ordre du jeu, et tous
 * les sièges restent visibles sans défilement.
 *
 * Chaque siège porte, dans cet ordre de lecture : une pastille
 * avec son **initiale et son motif** — deux clés non chromatiques, parce que
 * rouge et vert sur un feutre vert est le pire couple possible pour une
 * deutéranopie —, son nom, une **jauge** proportionnelle à son nombre de
 * cartes, et le nombre en chiffres tabulaires.
 *
 * La jauge est le rapport de force, et elle est à la même échelle que la
 * mienne en bas d'écran : c'est ainsi qu'on compare, et c'est la seule réponse
 * en un coup d'œil à la seule question qui compte pendant une partie.
 */

import { motion } from 'motion/react';

import type { GameView, SeatInfo } from '@bataillotom/engine';

import { ELIMINATED_MS, SLAP_IN_MS, SPRING, seatOf } from '../anim/tokens.js';
import { TURN_URGENT_MS, useRemaining } from '../lib/clock.js';
import type { Stage } from '../lib/queue.js';
import { cardsWord, gaugeRatio, seatLayout, seatStatusLabel, triesWord } from '../lib/table.js';
import { Maillot } from '../vestiaire/objets.js';
import { CardBack } from './CardFace.js';
import { CountRoll } from './CountRoll.js';

interface SeatStripProps {
  view: GameView;
  stage: Stage;
  seats: readonly number[];
  mySeat: number;
  totalCards: number;
  nameOf: (seat: number) => string;
  /** Échéance du tour courant, ou `null` hors phase de pose. */
  turnDeadline: number | null;
  clockOffset: number | null;
  /** L'occupation publiée par le serveur, par siège (absence, suppléance). */
  seatsInfo: readonly SeatInfo[];
  /** Enregistre le nœud d'un siège, pour que le tas sache où voler. */
  register: (seat: number, node: HTMLElement | null) => void;
}

export function SeatStrip({
  view,
  stage,
  seats,
  mySeat,
  totalCards,
  nameOf,
  turnDeadline,
  clockOffset,
  seatsInfo,
  register,
}: SeatStripProps) {
  const layout = seatLayout(seats);
  const card = (seat: number) => (
    <SeatCard
      key={seat}
      seat={seat}
      view={view}
      stage={stage}
      mySeat={mySeat}
      totalCards={totalCards}
      name={nameOf(seat)}
      turnDeadline={turnDeadline}
      clockOffset={clockOffset}
      seatsInfo={seatsInfo}
      register={register}
    />
  );
  const many = seats.length > 3;

  return (
    <div
      className={`seats${many ? ' seats--many' : ''}${seats.length === 1 ? ' seats--duel' : ''}`}
      role="group"
      aria-label="Les adversaires"
      style={{ '--seat-count': seats.length } as React.CSSProperties}
    >
      <ul className="seats__side seats__side--left">{layout.left.map(card)}</ul>
      <ul className="seats__side seats__side--top">{layout.top.map(card)}</ul>
      <ul className="seats__side seats__side--right">{layout.right.map(card)}</ul>
    </div>
  );
}

function SeatCard({
  seat,
  view,
  stage,
  mySeat,
  totalCards,
  name,
  turnDeadline,
  clockOffset,
  seatsInfo,
  register,
}: {
  seat: number;
  view: GameView;
  stage: Stage;
  mySeat: number;
  totalCards: number;
  name: string;
  turnDeadline: number | null;
  clockOffset: number | null;
  seatsInfo: readonly SeatInfo[];
  register: (seat: number, node: HTMLElement | null) => void;
}) {
  const identity = seatOf(seat);
  // Le compte RACONTÉ, pas le compte final : le gagnant d'un tas voyait son
  // compteur bondir avant même que les cartes ne partent vers lui.
  const count = stage.handCounts[seat] ?? view.handCounts[seat] ?? 0;
  const eliminated = view.eliminated[seat] ?? false;
  const active =
    view.phase === 'over'
      ? false
      : view.phase === 'defi'
        ? view.defiSeat === seat
        : view.turn === seat && view.phase === 'pose';
  const lastWinner = stage.lastWinner === seat;
  const ratio = gaugeRatio(count, totalCards);
  const status = seatStatusLabel(seatsInfo[seat]);

  // `turn-urgent` : rien pendant les six premières secondes. L'alerte n'a de
  // sens que sur les deux dernières — un liseré qui se vide pendant huit
  // secondes est un mobile dans le champ de vision, et l'œil doit rester au tas.
  const left = useRemaining(active ? turnDeadline : null, clockOffset);
  const urgent = active && left > 0 && left <= TURN_URGENT_MS;

  const state = eliminated
    ? 'éliminé'
    : active
      ? view.phase === 'defi'
        ? 'répond au défi'
        : 'pose'
      : cardsWord(count);

  return (
    <motion.li
      ref={(node) => register(seat, node)}
      className={`seat${active ? ' seat--active' : ''}${stage.defi?.seat === seat ? ' seat--defi' : ''}${eliminated ? ' seat--out' : ''}${urgent ? ' seat--urgent' : ''}${lastWinner ? ' seat--winner' : ''}${status !== null ? ' seat--statut' : ''}`}
      style={{ '--seat-color': identity.color, '--seat-shade': identity.shade, '--seat-ink': identity.ink } as React.CSSProperties}
      animate={{
        opacity: eliminated ? 0.55 : 1,
        scale: eliminated ? 0.96 : 1,
      }}
      transition={{ duration: (stage.slapIn?.seat === seat ? SLAP_IN_MS : ELIMINATED_MS) / 1000 }}
      aria-label={`${name}, ${identity.name}, ${state}${status !== null ? `, ${status}` : ''}${lastWinner ? ', dernier gagnant' : ''}`}
    >
      {/* Son paquet, posé devant lui : l'épaisseur suit le compte. */}
      <span className="seat__pack" aria-hidden="true">
        {Array.from({ length: packLayers(count) }, (_, index) => (
          <CardBack key={index} className={`seat__back seat__back--${String(index)}`} />
        ))}
      </span>

      <Maillot identity={identity} initiale={initialOf(name, identity.mark)} className="seat__maillot" />

      <span className="seat__body">
        <span className="seat__name">{name}</span>
        <span className="seat__gauge" aria-hidden="true">
          <motion.span
            className="seat__fill"
            animate={{ scaleX: Math.max(0.02, ratio) }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
          />
        </span>
        {/* Une ligne à elle, réservée : « hors jeu » prenait la place du nom
            et le réduisait à une lettre (audit table, § 4.3). */}
        <span className="seat__tags" aria-hidden="true">
          {eliminated
            ? 'hors jeu'
            : stage.defi?.seat === seat
              ? `répond au défi · ${triesWord(stage.defi.triesLeft)}`
              : (status ?? (seat === mySeat ? 'vous' : '\u00a0'))}
        </span>
      </span>

      <span className="seat__count">
        <span className="seat__times" aria-hidden="true">×</span>
        <CountRoll value={count} />
      </span>

      {lastWinner && (
        <motion.span
          className="seat__crown"
          aria-hidden="true"
          title="Dernier gagnant"
          initial={{ scale: 0, opacity: 0, rotate: -30 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={SPRING.badge}
        >
          ★
        </motion.span>
      )}
    </motion.li>
  );
}

/** Des dos empilés : un de plus toutes les trois cartes, cinq au plus. */
export function packLayers(count: number): number {
  return count <= 0 ? 0 : Math.min(5, Math.ceil(count / 3));
}

/** L'initiale floquée sur le maillot : celle du pseudo, sinon la lettre du siège. */
export function initialOf(name: string, fallback: string): string {
  const first = [...name.trim()][0];
  return first === undefined ? fallback : first.toLocaleUpperCase('fr');
}
