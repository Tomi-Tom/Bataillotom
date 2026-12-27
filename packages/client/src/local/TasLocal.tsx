import { motion, useAnimationControls } from 'motion/react';
import { useLayoutEffect, useRef } from 'react';

import type { Card } from '@bataillotom/engine';

import { POSE_EASE, POSE_FLIGHT_MS, POSE_START_SCALE, prefersReducedMotion } from '../anim/tokens.js';
import { CardFace } from '../components/CardFace.js';
import { TapRing, depthShadow, tiltOf } from '../components/PileStage.js';
import { poseOrigin, type Box } from '../lib/flight.js';
import type { Stage } from '../lib/queue.js';
import type { Deadline } from '../lib/store.js';
import { versCadre } from './cadre.js';

/** Les cartes montrées de face : le sandwich et la suite en demandent trois. */
const EVENTAIL = 3;

/**
 * Le tas, au milieu du téléphone. L'éventail est plus ouvert qu'à l'écran d'un
 * seul joueur, et chaque carte porte son rang dans les deux sens : personne
 * n'est assis du mauvais côté. Il ne capte aucun doigt — on tape à travers lui.
 */
export function TasLocal({
  stage,
  deadline,
  angle,
  boiteDuCamp,
  noeud,
}: {
  stage: Stage;
  deadline: Deadline | null;
  /** Rotation du terrain à l'écran. */
  angle: number;
  boiteDuCamp: (seat: number) => Box | null;
  noeud: (node: HTMLDivElement | null) => void;
}) {
  const debut = Math.max(0, stage.pile.length - EVENTAIL);
  const anneau = deadline?.kind === 'tap' && stage.armed.length > 0;
  return (
    <div className="tas-local">
      <div
        ref={noeud}
        className="pile"
        role="group"
        aria-label={stage.pile.length === 0 ? 'Tas vide' : `Le tas, ${String(stage.pile.length)} cartes`}
      >
        <TapRing
          visible={anneau}
          deadline={anneau ? deadline.at : null}
          durationMs={anneau ? deadline.durationMs : null}
          offset={null}
          locked={false}
        />
        <div className="pile__fan">
          {debut > 0 && <span className="pile__depth" style={{ boxShadow: depthShadow(debut) }} aria-hidden="true" />}
          {stage.pile.slice(debut).map((card, i, vues) => (
            <CarteLocale
              key={`${String(debut + i)}-${card}`}
              card={card}
              armee={stage.armed.includes(debut + i)}
              rang={vues.length - 1 - i}
              de={i === vues.length - 1 && stage.drop?.card === card ? stage.drop.seat : null}
              angle={angle}
              boiteDuCamp={boiteDuCamp}
            />
          ))}
          {stage.pile.length === 0 && <div className="pile__empty" aria-hidden="true" />}
        </div>
      </div>
    </div>
  );
}

function CarteLocale({
  card,
  armee,
  rang,
  de,
  angle,
  boiteDuCamp,
}: {
  card: Card;
  armee: boolean;
  /** 0 pour la carte du dessus. */
  rang: number;
  /** Le joueur qui vient de la poser, ou `null`. */
  de: number | null;
  angle: number;
  boiteDuCamp: (seat: number) => Box | null;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const controls = useAnimationControls();
  const penche = tiltOf(card);

  // Comme au jeu en ligne : la carte part du paquet de son joueur, sa face
  // lisible dès la première image, le même temps pour tout le monde.
  useLayoutEffect(() => {
    const node = ref.current;
    const camp = de === null ? null : boiteDuCamp(de);
    if (node === null || camp === null || prefersReducedMotion()) {
      controls.set({ x: 0, y: 0, scale: 1, rotate: penche });
      return;
    }
    const o = poseOrigin(
      camp,
      node.getBoundingClientRect(),
      { width: window.innerWidth, height: window.innerHeight },
      POSE_START_SCALE,
    );
    const p = versCadre(o.x, o.y, angle);
    controls.set({ x: p.x, y: p.y, scale: POSE_START_SCALE, rotate: penche + (p.x > 0 ? -12 : 12) });
    void controls.start({
      x: 0,
      y: 0,
      scale: 1,
      rotate: penche,
      transition: { duration: POSE_FLIGHT_MS / 1000, ease: [...POSE_EASE] },
    });
    // Au montage seulement : une carte posée ne revole jamais.
  }, []);

  return (
    <motion.div
      ref={ref}
      className="pile__slot"
      style={{ '--depth': rang } as React.CSSProperties}
      animate={controls}
    >
      <CardFace card={card} armed={armee} top={rang === 0} deFace />
    </motion.div>
  );
}
