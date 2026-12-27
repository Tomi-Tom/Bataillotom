/**
 * Une carte du Vestiaire : papier blanc, points ou figure imprimés, index de
 * coin à l'encre de la table.
 *
 * Le dessin (points, As, figure en double tête) est une image SVG faite à la
 * main, décodée d'avance (`vestiaire/cartes.ts`) : poser une figure au moment
 * d'une claque ne coûte plus soixante chemins à construire. Les index restent
 * en texte : nets à toute taille, et c'est eux qu'on lit.
 *
 * L'index occupe un bon cinquième de la largeur : dans l'éventail du tas, une
 * carte recouverte ne montre que sa marge gauche, et c'est là qu'on lit le
 * rang d'un sandwich. Les enseignes ne déclenchent jamais rien (R7–R12) :
 * elles restent petites, sous le rang.
 */

import { rankOf, suitOf, type Card } from '@bataillotom/engine';

import { cardName, isRedSuit, rankLabel } from '../lib/table.js';
import { faceUrl, SUIT_PATHS } from '../vestiaire/cartes.js';

interface CardFaceProps {
  card: Card;
  /** Le liseré du déclencheur : cette carte fait partie du motif. */
  armed?: boolean;
  /** Carte du dessus : légèrement relevée, ombre plus franche. */
  top?: boolean;
  /** Un index de plus, tête en bas, au bord gauche : lisible aussi d'en face dans l'éventail. */
  deFace?: boolean;
  className?: string;
}

function Index({ card, corner }: { card: Card; corner: 'tl' | 'br' | 'bl' }) {
  const label = rankLabel(card);
  return (
    <span className={`card__idx card__idx--${corner}`} aria-hidden="true">
      <b className={`card__rank${label.length > 1 ? ' card__rank--wide' : ''}`}>{label}</b>
      <svg className="card__suit" viewBox="0 0 20 20">
        <path d={SUIT_PATHS[suitOf(card)]} />
      </svg>
    </span>
  );
}

export function CardFace({ card, armed = false, top = false, deFace = false, className = '' }: CardFaceProps) {
  const red = isRedSuit(card);
  const rank = rankOf(card);
  const figure = rank === 'J' || rank === 'Q' || rank === 'K';
  return (
    <div
      className={`card card--face${red ? ' card--red' : ''}${figure ? ' card--figure' : ''}${armed ? ' card--armed' : ''}${top ? ' card--top' : ''} ${className}`}
      role="img"
      aria-label={cardName(card)}
    >
      <img className="card__art" src={faceUrl(card)} alt="" draggable={false} decoding="sync" />
      <Index card={card} corner="tl" />
      <Index card={card} corner="br" />
      {deFace && <Index card={card} corner="bl" />}
    </div>
  );
}

/** Un dos de carte : le maillot rayé de l'A.S. Cyrnos. Une seule image, partout. */
export function CardBack({ className = '', muted = false }: { className?: string; muted?: boolean }) {
  return (
    <div
      className={`card card--back${muted ? ' card--muted' : ''} ${className}`}
      aria-hidden="true"
    />
  );
}
