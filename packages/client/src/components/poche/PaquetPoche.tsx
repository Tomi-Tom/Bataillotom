/**
 * Mon paquet, au téléphone : posé au bord du tableau, sous le pouce.
 *
 * Une seule règle, et elle se retient : **mon paquet pose, tout le reste de
 * l'écran tape**. Il ne tape jamais à ma place — marteler le paquet ne doit pas
 * gagner un tas — et il ne coûte jamais de carte.
 */

import { motion } from 'motion/react';

import type { GameView } from '@bataillotom/engine';

import { SPRING, seatOf } from '../../anim/tokens.js';
import { pingTone } from '../../lib/clock.js';
import { useLancer } from '../../lib/lancer.js';
import { cardsWord, mineCallLabel } from '../../lib/table.js';
import { Maillot } from '../../vestiaire/objets.js';
import { CardBack } from '../CardFace.js';
import { CountRoll } from '../CountRoll.js';
import { initialOf } from '../SeatStrip.js';

interface PaquetPocheProps {
  view: GameView;
  seat: number;
  name: string;
  rttMs: number | null;
  burnKey: number;
  shownCount?: number;
  onPose: () => void;
  register: (node: HTMLElement | null) => void;
}

export function PaquetPoche({ view, seat, name, rttMs, burnKey, shownCount, onPose, register }: PaquetPocheProps) {
  const identity = seatOf(seat);
  const count = view.myHand.length;
  const elimine = view.eliminated[seat] ?? false;
  const monTour =
    (view.phase === 'pose' && view.turn === seat) || (view.phase === 'defi' && view.defiSeat === seat);
  const peut = monTour && count > 0 && !elimine;
  const shown = shownCount ?? count;
  const { carte, prise } = useLancer({ peut, onLancer: onPose });
  const revenir = elimine && mineCallLabel(view, seat).variant === 'tap';

  return (
    <section
      className={`paquet${peut ? ' paquet--tour' : ''}${elimine ? ' paquet--hors' : ''}`}
      style={{ '--seat-color': identity.color, '--seat-ink': identity.ink } as React.CSSProperties}
      aria-label="Votre main"
    >
      <button
        type="button"
        className="paquet__prise"
        aria-disabled={!peut}
        aria-label={
          peut
            ? `Poser la carte du dessus — ${cardsWord(count)} en main`
            : `${cardsWord(count)} en main — ce n’est pas votre tour`
        }
        {...prise}
      >
        <span className="paquet__moi">
          <span className="paquet__compte">
            <span className="seat__times" aria-hidden="true">×</span>
            <CountRoll value={shown} />
          </span>
          <span className="paquet__nom">
            <Maillot identity={identity} initiale={initialOf(name, identity.mark)} className="paquet__maillot" />
            <span>{name}</span>
          </span>
        </span>

        <span className="paquet__pile" ref={register} aria-hidden="true">
          <motion.span
            key={burnKey}
            className="paquet__dedans"
            initial={burnKey > 0 ? { x: -10, rotate: -3 } : false}
            animate={{ x: 0, rotate: 0 }}
            transition={SPRING.card}
          >
            {Array.from({ length: Math.min(Math.max(shown - 1, 0), 4) }, (_, index) => (
              <CardBack key={index} className={`mine__card mine__card--${String(index)}`} />
            ))}
            {shown > 0 && (
              <span className="paquet__dessus" ref={carte}>
                <CardBack />
              </span>
            )}
          </motion.span>
        </span>

        <span className="paquet__mot" aria-hidden="true">
          {peut ? (
            <>
              <b>Lancez</b>
              <small>vers le tas</small>
            </>
          ) : revenir ? (
            <>
              <b>Hors jeu</b>
              <small>une paire vous ramène</small>
            </>
          ) : elimine ? (
            <b>Hors jeu</b>
          ) : null}
        </span>
      </button>
      <p className="paquet__ping" aria-label={rttMs === null ? 'latence inconnue' : `latence ${String(Math.round(rttMs))} millisecondes`}>
        <span className={`ping__dot ping__dot--${pingTone(rttMs)}`} aria-hidden="true" />
        <span className="tnum">{rttMs === null ? '—' : Math.round(rttMs)}</span> ms
      </p>
    </section>
  );
}
