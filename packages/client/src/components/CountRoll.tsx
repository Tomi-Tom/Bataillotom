/**
 * Un compteur qui roule vers sa nouvelle valeur.
 *
 * Jamais de saut sec : c'est ce qui rend le rapport de force lisible en vision
 * périphérique. Quand un tas de quatorze cartes change de main, le nombre qui
 * défile dit l'ampleur du transfert ; le même nombre remplacé d'un coup ne dit
 * rien du tout, et on ne s'en aperçoit même pas.
 *
 * Les chiffres sont tabulaires : un compteur qui change ne décale jamais ce
 * qui l'entoure — condition première d'une mise en page figée pendant les 1500
 * millisecondes qui comptent.
 */

import { useEffect, useRef, useState } from 'react';

import { COUNT_ROLL_MS, prefersReducedMotion } from '../anim/tokens.js';

interface CountRollProps {
  value: number;
  className?: string;
  /** Durée du roulement. Par défaut `COUNT_ROLL_MS`. */
  durationMs?: number;
}

export function CountRoll({ value, className = '', durationMs = COUNT_ROLL_MS }: CountRollProps) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);

  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    if (prefersReducedMotion()) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const ratio = Math.min(1, (now - t0) / durationMs);
      // Sortie douce : le compteur freine en arrivant, il ne heurte pas.
      const eased = 1 - (1 - ratio) * (1 - ratio);
      setShown(Math.round(start + (value - start) * eased));
      if (ratio < 1) {
        frame = requestAnimationFrame(step);
        return;
      }
      from.current = value;
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs]);

  return (
    <span className={`tnum ${className}`}>{shown}</span>
  );
}
