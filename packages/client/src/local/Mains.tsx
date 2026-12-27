import { useImperativeHandle, useRef } from 'react';

import { prefersReducedMotion, seatOf } from '../anim/tokens.js';
import { gantSvg } from '../vestiaire/objets.js';

export interface MainsRef {
  /** Pose le gant d'un joueur là où son doigt vient de toucher. */
  poser: (seat: number, x: number, y: number, angle: number) => void;
}

/**
 * Le gant sous le doigt. Il paraît dans le geste même, sans passer par React :
 * il ne dit pas qui a gagné, il dit « votre main est arrivée ».
 */
export function Mains({ joueurs, ref }: { joueurs: number; ref: React.Ref<MainsRef> }) {
  const couche = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({
    poser(seat, x, y, angle) {
      const gant = couche.current?.children[seat];
      if (!(gant instanceof HTMLElement) || typeof gant.animate !== 'function') return;
      gant.style.left = `${String(x)}px`;
      gant.style.top = `${String(y)}px`;
      const la = `rotate(${String(angle)}deg)`;
      gant.animate(
        prefersReducedMotion()
          ? [{ opacity: 0.8, transform: la }, { opacity: 0, transform: la }]
          : [
              { opacity: 0.95, transform: `${la} scale(1.25)` },
              { opacity: 0.95, transform: `${la} scale(1)`, offset: 0.2 },
              { opacity: 0, transform: `${la} scale(1)` },
            ],
        { duration: 340, easing: 'ease-out' },
      );
    },
  }));
  return (
    <div ref={couche} className="mains-locales" aria-hidden="true">
      {Array.from({ length: joueurs }, (_, seat) => (
        <span key={seat} dangerouslySetInnerHTML={{ __html: gantSvg(seatOf(seat).color) }} />
      ))}
    </div>
  );
}
