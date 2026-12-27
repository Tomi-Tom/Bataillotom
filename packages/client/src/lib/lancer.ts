/**
 * Lancer sa carte vers le tas.
 *
 * Le doigt prend la carte du dessus et la pousse : elle part dès qu'elle a
 * quitté le paquet, **sans attendre que le doigt se lève**. La main finit donc
 * son mouvement au-dessus du tas, prête à taper. Un simple toucher pose aussi.
 *
 * Ce geste ne vit que sur le paquet. Il ne regarde jamais les autres doigts :
 * un tap ailleurs part à l'instant où l'écran est touché, quoi que fasse
 * celui-ci.
 */

import { useCallback, useMemo, useRef } from 'react';

import { haptic } from '../anim/haptics.js';

/** Ce qu'il faut pousser pour que la carte parte, en pixels. */
export const SEUIL_LANCER = 26;
/** En deçà, le doigt n'a pas bougé : c'est un toucher. */
export const JEU_TOUCHER = 12;

/**
 * Le déplacement du doigt vu par un joueur : `haut` va vers le tas, `cote` vers
 * sa droite. `angle` est la rotation de sa place à l'écran, en degrés — un
 * joueur assis en face est à 180.
 */
export function deplacement(dx: number, dy: number, angle: number): { haut: number; cote: number } {
  const a = (angle * Math.PI) / 180;
  return {
    haut: dx * Math.sin(a) - dy * Math.cos(a),
    cote: dx * Math.cos(a) + dy * Math.sin(a),
  };
}

export type Geste = 'part' | 'touche' | 'suit' | 'rien';

/** Ce que vaut le geste à cet instant. */
export function lireGeste(haut: number, cote: number, leve: boolean): Geste {
  if (haut >= SEUIL_LANCER) return 'part';
  if (!leve) return 'suit';
  return Math.abs(haut) < JEU_TOUCHER && Math.abs(cote) < JEU_TOUCHER ? 'touche' : 'rien';
}

export interface Lancer {
  /** La carte du dessus : elle suit le doigt, sans passer par React. */
  carte: React.RefObject<HTMLSpanElement | null>;
  prise: {
    onPointerDown: (event: React.PointerEvent) => void;
    onPointerMove: (event: React.PointerEvent) => void;
    onPointerUp: (event: React.PointerEvent) => void;
    onPointerCancel: (event: React.PointerEvent) => void;
    onClick: (event: React.MouseEvent) => void;
  };
}

export function useLancer({
  peut,
  onLancer,
  angle = 0,
}: {
  /** Lu au moment où la carte part, pas à celui où le doigt se pose. */
  peut: boolean;
  onLancer: (instant: number) => void;
  angle?: number;
}): Lancer {
  const carte = useRef<HTMLSpanElement | null>(null);
  const doigt = useRef<{ id: number; x: number; y: number; parti: boolean } | null>(null);
  const actuel = useRef({ peut, onLancer, angle });
  actuel.current = { peut, onLancer, angle };

  const reposer = useCallback(() => {
    if (carte.current) carte.current.style.transform = '';
  }, []);

  const lancer = useCallback((instant: number) => {
    if (actuel.current.peut) {
      haptic('tap');
      actuel.current.onLancer(instant);
      return;
    }
    // Pas mon tour : la carte se cabre et reste là. Rien ne part, rien ne coûte.
    const node = carte.current;
    if (node !== null && typeof node.animate === 'function') {
      node.animate(
        [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }],
        { duration: 150 },
      );
    }
  }, []);

  const prise = useMemo<Lancer['prise']>(
    () => ({
      onPointerDown: (event) => {
        if (doigt.current !== null) return;
        doigt.current = { id: event.pointerId, x: event.clientX, y: event.clientY, parti: false };
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Doigt déjà relevé : le geste se lira au lever.
        }
      },
      onPointerMove: (event) => {
        const d = doigt.current;
        if (d === null || d.id !== event.pointerId || d.parti) return;
        const { haut, cote } = deplacement(event.clientX - d.x, event.clientY - d.y, actuel.current.angle);
        if (lireGeste(haut, cote, false) === 'part') {
          d.parti = true;
          reposer();
          lancer(event.timeStamp);
          return;
        }
        if (carte.current) {
          carte.current.style.transform = `translate(${(cote * 0.6).toFixed(1)}px, ${(-Math.max(-6, haut)).toFixed(1)}px)`;
        }
      },
      onPointerUp: (event) => {
        const d = doigt.current;
        if (d === null || d.id !== event.pointerId) return;
        doigt.current = null;
        reposer();
        if (d.parti) return;
        const { haut, cote } = deplacement(event.clientX - d.x, event.clientY - d.y, actuel.current.angle);
        if (lireGeste(haut, cote, true) !== 'rien') lancer(event.timeStamp);
      },
      onPointerCancel: (event) => {
        if (doigt.current?.id !== event.pointerId) return;
        doigt.current = null;
        reposer();
      },
      // Le clavier et les lecteurs d'écran : un clic sans doigt.
      onClick: (event) => {
        if (event.detail === 0) lancer(event.timeStamp);
      },
    }),
    [lancer, reposer],
  );

  return { carte, prise };
}
