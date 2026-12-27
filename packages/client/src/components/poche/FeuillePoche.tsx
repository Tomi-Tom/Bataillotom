import { AnimatePresence, motion } from 'motion/react';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';

import { SPRING } from '../../anim/tokens.js';
import { useRetour } from '../../lib/retour.js';

/**
 * Ce qui se consulte, au téléphone : une feuille du coach, glissée depuis le
 * bas. On la ferme en touchant à côté, avec sa croix, avec le bouton « retour »
 * du téléphone ou la touche Échap.
 */
export function FeuillePoche({
  ouverte,
  titre,
  onFermer,
  children,
}: {
  ouverte: boolean;
  titre: string;
  onFermer: () => void;
  children: React.ReactNode;
}) {
  useRetour(ouverte, onFermer);
  useEffect(() => {
    if (!ouverte) return;
    const touche = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onFermer();
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [ouverte, onFermer]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {ouverte && (
        <motion.div
          className="feuille-poche"
          role="dialog"
          aria-modal="true"
          aria-label={titre}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          // Un doigt dans la feuille ne tape jamais sur le tas.
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button type="button" className="feuille-poche__voile" aria-label="Fermer" onClick={onFermer} />
          <motion.div
            className="feuille-poche__corps"
            initial={{ y: '104%' }}
            animate={{ y: 0 }}
            exit={{ y: '104%', transition: { duration: 0.18, ease: 'easeIn' } }}
            transition={SPRING.panel}
          >
            <header className="feuille-poche__tete">
              <h2>{titre}</h2>
              <button type="button" className="feuille-poche__croix" aria-label="Fermer" onClick={onFermer} autoFocus>
                <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                  <path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                </svg>
              </button>
            </header>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
