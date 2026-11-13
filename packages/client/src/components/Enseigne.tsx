/**
 * Le panneau LED du quatrième arbitre, levé dans le coin du tableau.
 *
 * Il dit la même chose que le mot du centre (`centerCall`), pour l'œil qui
 * regarde ailleurs : rouge « ATTENDEZ », vert « TAPEZ ! », ambre « À VOUS ».
 * Il ne s'allume en vert que si le déclencheur est déjà à l'écran — jamais
 * avant la carte — et reste vert même pendant un défi, quand la claque y est
 * permise (`claqueEnDefi`).
 *
 * Quand il passe au vert, on le lève d'un coup sec (180 ms) ; rien d'autre ne
 * bouge, et rien en mouvement réduit.
 */

import { useEffect, useRef } from 'react';

import type { GameView } from '@bataillotom/engine';

import { prefersReducedMotion } from '../anim/tokens.js';
import type { Stage } from '../lib/queue.js';
import { centerCall } from '../lib/table.js';
import { PanneauLed } from '../vestiaire/objets.js';

export function Enseigne({ view, stage, seat }: { view: GameView; stage: Stage; seat: number }) {
  const call = centerCall(view, stage.armed, stage.armedLabel, seat);
  const ton = call.variant === 'tap' ? 'vert' : call.variant === 'wait' ? 'rouge' : 'ambre';
  const mot = call.variant === 'tap' ? 'TAPEZ !' : call.variant === 'turn' ? 'À VOUS' : call.variant === 'over' ? 'FIN' : 'ATTENDEZ';
  const ref = useRef<HTMLDivElement | null>(null);
  const avant = useRef(ton);

  useEffect(() => {
    const node = ref.current;
    const etait = avant.current;
    avant.current = ton;
    if (ton !== 'vert' || etait === 'vert' || node === null || typeof node.animate !== 'function') return;
    if (prefersReducedMotion() || document.documentElement.dataset.mouvement === 'reduit') return;
    node.animate(
      [
        { transform: 'translateY(26px) rotate(-3deg)' },
        { transform: 'translateY(-5px) rotate(1deg)', offset: 0.6 },
        { transform: 'none' },
      ],
      { duration: 180, easing: 'ease-out' },
    );
  }, [ton]);

  return (
    <div ref={ref} className="enseigne" data-ton={ton}>
      <PanneauLed mot={mot} ton={ton} />
    </div>
  );
}
