/**
 * Une carte, dessinée.
 *
 * Les anciens assets `public/cards/classic/*.webp`, hérités de Belotom, sont
 * abandonnés : le 9 de pique et le 10 de cœur y sont des pictogrammes
 * d'anneaux concentriques, sans index, sans chiffre, sans lettre. Pour
 * distinguer un 9 d'un 10 il fallait **compter les anneaux**, et le Roi était
 * une couronne rouge sans « R ». Dans un jeu qui est une comparaison de rangs
 * sous 300 ms, le temps de reconnaissance de la carte dépassait le temps de
 * réaction : on ne jouait plus au réflexe, on jouait à l'inventaire.
 *
 * Ce qui les remplace tient en une règle : **l'index de rang occupe le centre
 * et plus de la moitié de la hauteur**, en noir ou en rouge selon l'enseigne ;
 * l'enseigne se réduit à un sigle en coin. Les règles disent que les enseignes
 * ne déclenchent jamais rien (R7–R12) — elles n'ont donc aucun droit au centre.
 *
 * Aucune image, aucun réseau, aucun préchargement : le rendu est du texte.
 */

import type { Card } from '@bataillotom/engine';

import { cardName, isRedSuit, rankLabel, suitSymbol } from '../lib/table.js';

interface CardFaceProps {
  card: Card;
  /** Le liseré du déclencheur : cette carte fait partie du motif. */
  armed?: boolean;
  /** Carte du dessus : légèrement relevée, ombre plus franche. */
  top?: boolean;
  className?: string;
}

export function CardFace({ card, armed = false, top = false, className = '' }: CardFaceProps) {
  const red = isRedSuit(card);
  const label = rankLabel(card);
  return (
    <div
      className={`card card--face${red ? ' card--red' : ''}${armed ? ' card--armed' : ''}${top ? ' card--top' : ''} ${className}`}
      role="img"
      aria-label={cardName(card)}
    >
      <span className="card__corner card__corner--tl" aria-hidden="true">
        {suitSymbol(card)}
      </span>
      <span
        className={`card__index${label.length > 1 ? ' card__index--wide' : ''}`}
        aria-hidden="true"
      >
        {label}
      </span>
      <span className="card__corner card__corner--br" aria-hidden="true">
        {suitSymbol(card)}
      </span>
    </div>
  );
}

/** Un dos de carte. Sert à la main, aux brûlées et à la masse qui s'envole. */
export function CardBack({ className = '', muted = false }: { className?: string; muted?: boolean }) {
  return (
    <div
      className={`card card--back${muted ? ' card--muted' : ''} ${className}`}
      aria-hidden="true"
    />
  );
}
