import { useEffect, useRef, useState } from 'react';

import { haptic } from '../../anim/haptics.js';
import { prefersReducedMotion } from '../../anim/tokens.js';
import { geste } from '../../audio/bruitages.js';
import { gantSvg } from '../../vestiaire/objets.js';
import { CardFace } from '../CardFace.js';

/**
 * Le jeu en une image, et en un doigt : deux 9, on tape. Le gant s'abat pour de
 * vrai, avec son bruit — la règle s'apprend en touchant l'accueil.
 */
export function Essai() {
  const gant = useRef<HTMLSpanElement>(null);
  const cartes = useRef<HTMLSpanElement>(null);
  const [tape, setTape] = useState(0);

  useEffect(() => {
    if (tape === 0) return;
    const fin = setTimeout(() => setTape(0), 1400);
    return () => clearTimeout(fin);
  }, [tape]);

  const frapper = (): void => {
    geste();
    haptic('win');
    setTape((n) => n + 1);
    const reduit = prefersReducedMotion();
    gant.current?.animate?.(
      reduit
        ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'none' }]
        : [
            { opacity: 1, transform: 'translateY(60px) scale(1.4) rotate(14deg)' },
            { opacity: 1, transform: 'translateY(0) scale(1) rotate(6deg)', offset: 0.16 },
            { opacity: 1, transform: 'translateY(0) scale(1) rotate(6deg)', offset: 0.6 },
            { opacity: 0, transform: 'translateY(16px) scale(1.08) rotate(6deg)' },
          ],
      { duration: 620, easing: 'ease-out' },
    );
    if (!reduit) {
      cartes.current?.animate?.(
        [
          { transform: 'none' },
          { transform: 'none', offset: 0.16 },
          { transform: 'translate(3px, -9px) rotate(3deg)', offset: 0.32 },
          { transform: 'none' },
        ],
        { duration: 520, easing: 'ease-out' },
      );
    }
  };

  return (
    <button
      type="button"
      className="essai"
      aria-label="Deux neuf : une paire. Essayez de taper."
      // Le doigt posé suffit, comme à la table.
      onPointerDown={frapper}
      onClick={(event) => {
        if (event.detail === 0) frapper();
      }}
    >
      <span ref={cartes} className="essai__tas" aria-hidden="true">
        <CardFace card="9C" armed />
        <CardFace card="9D" armed />
      </span>
      <span
        ref={gant}
        className="essai__gant"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: gantSvg('#1f4fa0') }}
      />
      <span className="essai__mot">{tape > 0 ? 'Le tas est à vous !' : 'Une paire ? Tapez !'}</span>
    </button>
  );
}
