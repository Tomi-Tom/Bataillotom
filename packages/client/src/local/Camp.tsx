import { retourOuvert, type GameView } from '@bataillotom/engine';

import { seatOf } from '../anim/tokens.js';
import { CardBack } from '../components/CardFace.js';
import { CountRoll } from '../components/CountRoll.js';
import { useLancer } from '../lib/lancer.js';
import type { Stage } from '../lib/queue.js';
import { cardsWord, rankName, triesWord } from '../lib/table.js';
import { EMPREINTE_SVG, Plot } from '../vestiaire/objets.js';
import type { VerdictLocal } from './arbitre.js';

/** Ce que lit un joueur dans son camp : un mot en grand, une précision dessous. */
export interface MotDuCamp {
  ton: 'tour' | 'tape' | 'attend' | 'gagne' | 'double' | 'faux' | 'hors';
  mot: string;
  precision: string;
  /** Les essais qu'il lui reste à un défi. */
  essais?: number;
}

export function motDuCamp(
  view: GameView,
  stage: Stage,
  seat: number,
  nom: (seat: number) => string,
  verdict: VerdictLocal | null,
): MotDuCamp {
  if (view.phase === 'over') {
    return view.winner === seat
      ? { ton: 'gagne', mot: 'Gagné !', precision: 'tout est à vous' }
      : { ton: 'attend', mot: 'Perdu', precision: `${nom(view.winner ?? 0)} l’emporte` };
  }
  if (verdict !== null) {
    switch (verdict.genre) {
      case 'gagne':
        return { ton: 'gagne', mot: 'Gagné !', precision: verdict.reaction === null ? 'le tas est à vous' : `en ${String(verdict.reaction)} ms` };
      case 'double':
        return { ton: 'double', mot: 'Doublé', precision: verdict.ecart > 0 ? `de ${String(verdict.ecart)} ms` : 'au même instant' };
      case 'trop-tard':
        return { ton: 'attend', mot: 'Trop tard', precision: 'rien de perdu' };
      case 'faux':
        return { ton: 'faux', mot: 'Faux tap', precision: verdict.elimine ? 'c’était la dernière carte' : 'une carte brûlée' };
    }
  }
  const hors = view.eliminated[seat] === true;
  const peutRevenir = hors && retourOuvert(view);
  if (view.phase === 'tap-window' && stage.armed.length > 0 && (!hors || peutRevenir)) {
    return { ton: 'tape', mot: 'Tapez !', precision: stage.armedLabel ?? '' };
  }
  if (hors) return { ton: 'hors', mot: 'Hors jeu', precision: peutRevenir ? 'une paire vous ramène' : '' };
  if ((view.phase === 'pose' || view.phase === 'defi') && view.turn === seat) {
    return view.phase === 'defi' && view.defiRank !== null
      ? { ton: 'tour', mot: 'À vous', precision: `défi ${rankName(view.defiRank)}`, essais: view.defiTriesLeft }
      : { ton: 'tour', mot: 'À vous', precision: 'lancez une carte' };
  }
  if (view.phase === 'defi') {
    return { ton: 'attend', mot: nom(view.turn), precision: `a ${triesWord(view.defiTriesLeft)}` };
  }
  return { ton: 'attend', mot: nom(view.turn), precision: 'joue' };
}

/**
 * Un camp : le bout de téléphone d'un joueur, tourné vers lui.
 *
 * La même règle qu'en ligne : son paquet pose, tout le reste de son camp tape.
 * La frappe part au doigt posé, et l'arbitre reçoit l'heure de ce doigt.
 */
export function Camp({
  seat,
  zone,
  enFace,
  angle,
  nom,
  compte,
  brule,
  peut,
  mot,
  onPose,
  onFrappe,
  paquet,
}: {
  seat: number;
  zone: string;
  enFace: boolean;
  /** Rotation totale du camp à l'écran, en degrés. */
  angle: number;
  nom: string;
  compte: number;
  /** Change quand une de ses cartes brûle : le paquet tressaute. */
  brule: number;
  peut: boolean;
  mot: MotDuCamp;
  onPose: () => void;
  onFrappe: (event: React.PointerEvent) => void;
  paquet: (node: HTMLElement | null) => void;
}) {
  const identity = seatOf(seat);
  const { carte, prise } = useLancer({ peut, onLancer: onPose, angle });
  return (
    <section
      className={`camp camp--${zone} camp--${mot.ton}${enFace ? ' camp--face' : ''}`}
      style={{ '--seat-color': identity.color, '--seat-ink': identity.ink } as React.CSSProperties}
      aria-label={`Le camp de ${nom}`}
      data-siege={seat}
      onPointerDown={(event) => {
        if (event.target instanceof Element && event.target.closest('.camp__paquet') !== null) return;
        event.preventDefault();
        onFrappe(event);
      }}
    >
      <span className="camp__main" aria-hidden="true" dangerouslySetInnerHTML={{ __html: EMPREINTE_SVG }} />
      <p className="camp__mot" aria-hidden="true">
        <b>{mot.mot}</b>
        <span>
          {mot.precision}
          {mot.essais !== undefined && (
            <i>
              {Array.from({ length: mot.essais }, (_, i) => (
                <Plot key={i} />
              ))}
            </i>
          )}
        </span>
      </p>
      <button
        type="button"
        className="camp__paquet"
        aria-disabled={!peut}
        aria-label={`${nom}, ${cardsWord(compte)}${peut ? ' : poser la carte du dessus' : ''}`}
        {...prise}
      >
        <span className="camp__qui">
          <span className="camp__compte tnum">
            <CountRoll value={compte} />
          </span>
          <span className="camp__nom">{nom}</span>
        </span>
        <span key={brule} className={`paquet__pile${brule > 0 ? ' camp__pile--brule' : ''}`} ref={paquet} aria-hidden="true">
          {compte > 1 && <CardBack className="camp__dessous" />}
          {compte > 0 && (
            <span className="paquet__dessus" ref={carte}>
              <CardBack />
            </span>
          )}
        </span>
      </button>
    </section>
  );
}
