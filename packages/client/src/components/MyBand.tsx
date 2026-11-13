/**
 * La bande basse : moi.
 *
 * Mon compte de cartes en très grand, sur une jauge à la **même échelle** que
 * celle des adversaires en haut d'écran — c'est ainsi qu'on compare, et c'est
 * tout ce qu'on demande à cette bande de dire.
 *
 * Il n'y a plus de bouton « Poser » de 80 px : quand c'est mon tour, **toute
 * la bande** devient la surface de pose, et la barre d'espace pose aussi.
 * Cliquer un petit bouton en gardant la main prête à taper est une contorsion ;
 * les deux gestes doivent tomber sous le même doigt.
 *
 * Ma latence est affichée en clair, en permanence. On AFFICHE le réseau, on ne
 * le corrige jamais : un joueur qui perd avec 38 ms de ping contre 12 sait
 * pourquoi et ne soupçonne pas le jeu.
 */

import { motion } from 'motion/react';

import type { GameView } from '@bataillotom/engine';

import { SPRING, seatOf } from '../anim/tokens.js';
import { pingTone } from '../lib/clock.js';
import { cardsWord, gaugeRatio, mineCallLabel } from '../lib/table.js';
import { CardBack } from './CardFace.js';
import { Maillot } from '../vestiaire/objets.js';
import { CountRoll } from './CountRoll.js';
import { initialOf } from './SeatStrip.js';

const PING_LABEL: Record<ReturnType<typeof pingTone>, string> = {
  inconnu: 'latence inconnue',
  bon: 'latence bonne',
  moyen: 'latence moyenne',
  mauvais: 'latence mauvaise',
};

interface MyBandProps {
  view: GameView;
  seat: number;
  name: string;
  totalCards: number;
  rttMs: number | null;
  /** Vrai si un faux tap vient d'arracher une carte : la main tressaille. */
  burnKey: number;
  /** Le compte raconté par la file, s'il diffère encore de la vérité. */
  shownCount?: number;
  onPose: () => void;
  register: (node: HTMLElement | null) => void;
}

export function MyBand({
  view,
  seat,
  name,
  totalCards,
  rttMs,
  burnKey,
  shownCount,
  onPose,
  register,
}: MyBandProps) {
  const identity = seatOf(seat);
  const count = view.myHand.length;
  const eliminated = view.eliminated[seat] ?? false;
  const myTurn =
    (view.phase === 'pose' && view.turn === seat) ||
    (view.phase === 'defi' && view.defiSeat === seat);
  const canPose = myTurn && count > 0 && !eliminated;
  // Ce que je peux faire se lit dans la vérité ; ce que je vois, dans le récit.
  const shown = shownCount ?? count;
  const tone = pingTone(rttMs);
  const call = mineCallLabel(view, seat);

  return (
    <section
      ref={register}
      className={`mine${canPose ? ' mine--turn' : ''}${eliminated ? ' mine--out' : ''}`}
      style={{ '--seat-color': identity.color, '--seat-shade': identity.shade, '--seat-ink': identity.ink } as React.CSSProperties}
      aria-label="Votre main"
    >
      <button
        type="button"
        className="mine__surface"
        onClick={onPose}
        disabled={!canPose}
        aria-label={
          canPose
            ? `Poser la carte du dessus — ${cardsWord(count)} en main`
            : `${cardsWord(count)} en main — ce n’est pas votre tour`
        }
      >
        <span className="mine__stack" aria-hidden="true">
          <motion.span
            key={burnKey}
            className="mine__stack-inner"
            initial={burnKey > 0 ? { x: -10, rotate: -3 } : false}
            animate={{ x: 0, rotate: 0 }}
            transition={SPRING.card}
          >
            {Array.from({ length: Math.min(shown, 5) }, (_, index) => (
              <CardBack key={index} className={`mine__card mine__card--${String(index)}`} />
            ))}
          </motion.span>
        </span>

        <span className="mine__figures">
          <span className="mine__count">
            <span className="seat__times" aria-hidden="true">×</span>
            <CountRoll value={shown} />
          </span>
          <span className="mine__gauge" aria-hidden="true">
            <motion.span
              className="mine__fill"
              animate={{ scaleX: Math.max(0.02, gaugeRatio(shown, totalCards)) }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            />
          </span>
          <span className="mine__name">
            <Maillot identity={identity} initiale={initialOf(name, identity.mark)} className="mine__maillot" />
            {name}
            {eliminated && <span className="mine__out"> · éliminé</span>}
          </span>
        </span>

        {/*
          Un éliminé n'est pas forcément fini : avec la variante « retour en
          tapant » (R24), un tas gagné le remet en jeu. Lui dire « hors jeu »
          serait lui faire quitter la table pour rien.
        */}
        <span className={`mine__call mine__call--${call.variant}`} aria-hidden="true">
          {call.text}
          {call.variant === 'pose' && <span className="mine__key"> — espace</span>}
        </span>
      </button>

      <p className="ping" aria-label={PING_LABEL[tone]}>
        <span className={`ping__dot ping__dot--${tone}`} aria-hidden="true" />
        <span className="ping__value tnum">{rttMs === null ? '—' : Math.round(rttMs)}</span>
        <span className="ping__unit">ms</span>
      </p>
    </section>
  );
}
