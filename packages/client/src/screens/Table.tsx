/**
 * La table de jeu : le tas au centre, le bouton de tap proéminent, les
 * adversaires autour, sa main en bas, le badge de retard, le bandeau de défi,
 * et l’écran de fin (vainqueur + rematch + retour au hub).
 *
 * Le client est muet : tout l’état vient du serveur via `view`. On se contente
 * de dessiner `view` et d’émettre des actions.
 */

import { AnimatePresence, motion } from 'motion/react';
import { useEffect } from 'react';

import { BackToHub } from '../components/BackToHub.js';
import { DefiBanner } from '../components/DefiBanner.js';
import { Hand } from '../components/Hand.js';
import { Pile } from '../components/Pile.js';
import { RetardBadge } from '../components/RetardBadge.js';
import { TapButton } from '../components/TapButton.js';
import { preloadDeck } from '../lib/cards.js';
import { useStore } from '../lib/store.js';
import type { GameView } from '@bataillotom/engine';
import { DECK } from '@bataillotom/engine';

interface TableProps {
  view: GameView;
  seat: number;
}

export function Table({ view, seat }: TableProps) {
  const slapFeedback = useStore((s) => s.slapFeedback);
  const notices = useStore((s) => s.notices);
  const dismissNotice = useStore((s) => s.dismissNotice);
  const rematch = useStore((s) => s.rematch);

  const gameOver = view.phase === 'over';
  const winner = view.winner;
  const playerCount = view.playerCount;
  const opponents = Array.from({ length: playerCount }, (_, i) => i).filter((i) => i !== seat);

  // Précharge les 32 assets cartes dès l'entrée en table pour éviter tout pop
  // visuel au premier tas (les navigateurs mettent en cache les Image()).
  useEffect(() => {
    preloadDeck(DECK, 'classic');
  }, []);

  return (
    <div className="table-felt table-screen">
      {/* Adversaires en arc de cercle en haut. */}
      <div className="opponents">
        {opponents.map((opp) => (
          <SeatPanel
            key={opp}
            seat={opp}
            view={view}
            isTurn={view.turn === opp && !gameOver}
          />
        ))}
      </div>

      {/* Bandeau de défi (phase defi). */}
      <DefiBanner view={view} seat={seat} />

      {/* Tas central + bouton de tap. */}
      <div className="table-center">
        <Pile
          cards={view.pile}
          actionCount={view.actionCount}
          burnedCount={view.burnedCount}
        />

        {/* Infos de phase (fenêtre de tap ouverte, etc.) */}
        <PhaseTag view={view} seat={seat} />

        <div className="tap-zone">
          <TapButton view={view} seat={seat} />
          <AnimatePresence>
            {slapFeedback !== null && <RetardBadge />}
          </AnimatePresence>
        </div>
      </div>

      {/* Main du joueur en bas. */}
      <div className="my-area">
        <Hand view={view} seat={seat} />
      </div>

      {/* Notifications éphémères. */}
      <div className="notices">
        <AnimatePresence initial={false}>
          {notices.map((notice) => (
            <NoticeCard
              key={notice.id}
              message={notice.message}
              tone={notice.tone}
              onDone={() => dismissNotice(notice.id)}
            />
          ))}
        </AnimatePresence>
      </div>

      {/* Écran de fin. */}
      <AnimatePresence>
        {gameOver && (
          <GameOver
            view={view}
            seat={seat}
            onRematch={() => void rematch()}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/** Panneau d'un adversaire : avatar, compte de cartes, état. */
function SeatPanel({
  seat,
  view,
  isTurn,
}: {
  seat: number;
  view: GameView;
  isTurn: boolean;
}) {
  const count = view.handCounts[seat] ?? 0;
  const eliminated = view.eliminated[seat] ?? false;
  const isSlapWinner = view.slapWinner === seat;

  return (
    <div
      className={`seat-panel${isTurn ? ' seat-panel--turn' : ''}${eliminated ? ' seat-panel--eliminated' : ''}`}
    >
      <span className="seat-panel__avatar">{seat + 1}</span>
      <div className="seat-panel__body">
        <span className="seat-panel__name">Joueur {seat + 1}</span>
        <span className="seat-panel__count tnum">{count} cartes</span>
      </div>
      {isSlapWinner && <span className="seat-panel__winner" title="Dernier gagnant du tas">★</span>}
      {eliminated && <span className="seat-panel__elim">ÉLIMINÉ</span>}
    </div>
  );
}

function PhaseTag({ view, seat }: { view: GameView; seat: number }) {
  let text: string | null = null;
  if (view.phase === 'tap-window') text = 'Tapez !';
  else if (view.phase === 'pose' && view.turn === seat) text = 'À vous de poser';
  else if (view.phase === 'pose') text = `Joueur ${view.turn + 1} pose…`;
  else if (view.phase === 'defi' && view.defiSeat === seat) text = 'Répondez au défi';
  else if (view.phase === 'defi') text = `Joueur ${(view.defiSeat ?? 0) + 1} répond au défi`;
  else if (view.phase === 'resolved') text = 'Manche résolue';

  if (text === null) return null;
  return (
    <div className="phase-tag" role="status">
      {text}
    </div>
  );
}

function NoticeCard({
  message,
  tone,
  onDone,
}: {
  message: string;
  tone: 'info' | 'error';
  onDone: () => void;
}) {
  // S'efface après 3 s.
  useTimeout(onDone, 3_000);
  return (
    <motion.div
      layout
      initial={{ y: 16, opacity: 0, scale: 0.96 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: 8, opacity: 0, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 240, damping: 26 }}
      className={`notice notice--${tone}`}
      role="status"
    >
      {message}
    </motion.div>
  );
}

function GameOver({
  view,
  seat,
  onRematch,
}: {
  view: GameView;
  seat: number;
  onRematch: () => void;
}) {
  const winner = view.winner;
  const youWon = winner === seat;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="game-over-overlay"
    >
      <motion.div
        initial={{ y: 24, scale: 0.94 }}
        animate={{ y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 24 }}
        className="game-over-card"
      >
        <p className="game-over__title">
          {youWon ? 'Victoire !' : `Joueur ${(winner ?? 0) + 1} gagne`}
        </p>
        <p className="game-over__subtitle">
          {youWon ? 'Vous avez ramassé tous les plis.' : 'Meilleure chance la prochaine.'}
        </p>
        <div className="game-over__actions">
          <button type="button" onClick={onRematch} className="primary-button">
            Rejouer
          </button>
          <BackToHub />
        </div>
      </motion.div>
    </motion.div>
  );
}

/** Minuteur qui appelle `onDone` après `delay` ms (effet de bord unique). */
function useTimeout(onDone: () => void, delay: number): void {
  useEffect(() => {
    const timer = setTimeout(onDone, delay);
    return () => clearTimeout(timer);
  }, [onDone, delay]);
}
