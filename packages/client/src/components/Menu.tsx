/**
 * Le menu du vestiaire : un sifflet en haut à droite, à côté du son, qui
 * ouvre la planchette du coach — réglages, aide, sortie.
 *
 * Une partie de bataille corse ne se met pas en pause : le serveur continue
 * de poser pour qui ne joue plus. La planchette le dit, et ne couvre jamais
 * le tas : elle se pose sur le côté, et Échap la referme.
 *
 * Le rendu (Économie, Équilibré, Splendide) est automatique ; le joueur peut
 * l'imposer ici. Le mouvement réduit du système reste un réglage à part : on
 * peut être en Splendide sans rien qui tremble.
 */

import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';

import { SPRING } from '../anim/tokens.js';
import { leaveTable } from '../lib/actions.js';
import { useRetour } from '../lib/retour.js';
import { useTelephone } from '../lib/telephone.js';
import { NOMS, PALIERS, qualite, useQualite, type Choix } from '../lib/qualite/index.js';
import { Sifflet } from '../vestiaire/objets.js';
import { Signature } from './Signature.js';

export function RenduPicker() {
  const { choix, palier, mouvement } = useQualite();
  const options: { id: Choix; label: string }[] = [
    { id: 'auto', label: `Auto (${NOMS[palier]})` },
    ...PALIERS.map((id) => ({ id, label: NOMS[id] })),
  ];
  return (
    <div className="rendu">
      <p className="planchette__titre-2">Rendu</p>
      <div className="rendu__choix" role="group" aria-label="Rendu de la table">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            className="rendu__bouton"
            aria-pressed={choix === option.id}
            onClick={() => qualite().choisir(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="planchette__note">
        Économie : tableau cuit, matériel immobile. Équilibré : pleine résolution, éclats. Splendide : lumière du tube
        en direct, vapeur des douches.
        {mouvement === 'reduit' ? ' Mouvement réduit actif (réglage du système) : rien ne tremble.' : ''}
      </p>
    </div>
  );
}

export function Menu({
  atTable,
  son,
}: {
  atTable: boolean;
  /** Au téléphone, les réglages du son se rangent ici : le coin de l'écran est rendu au jeu. */
  son?: React.ReactNode;
}) {
  const telephone = useTelephone();
  const [open, setOpen] = useState(false);
  const [onglet, setOnglet] = useState<'reglages' | 'aide'>('reglages');

  useRetour(telephone && open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="menu-bouton"
        aria-label="Menu : réglages et aide"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Sifflet />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="fenetre"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            // Un clic dans la fenêtre ne tape jamais sur le tas.
            onPointerDown={(event) => event.stopPropagation()}
          >
            <button type="button" className="fenetre__voile" aria-label="Fermer le menu" onClick={() => setOpen(false)} />
            <motion.section
              className="planchette planchette--menu"
              initial={{ x: 60, rotate: 4, opacity: 0 }}
              animate={{ x: 0, rotate: 1.5, opacity: 1 }}
              exit={{ x: 60, opacity: 0 }}
              transition={SPRING.panel}
            >
              <span className="planchette__pince" aria-hidden="true" />
              <h2 className="planchette__titre">Consignes du coach</h2>
              <div className="onglets" role="tablist">
                <button type="button" role="tab" aria-selected={onglet === 'reglages'} className="onglet" onClick={() => setOnglet('reglages')}>
                  Réglages
                </button>
                <button type="button" role="tab" aria-selected={onglet === 'aide'} className="onglet" onClick={() => setOnglet('aide')}>
                  Aide
                </button>
              </div>
              {onglet === 'reglages' ? (
                <>
                  {son}
                  <RenduPicker />
                </>
              ) : (
                <div className="aide">
                  <p className="planchette__feutre">Une paire ? On tape. Le plus rapide ramasse tout.</p>
                  <ul className="aide__liste">
                    {telephone ? (
                      <>
                        <li><b>Poser</b> : lancez la carte du dessus vers le tas, ou touchez votre paquet, quand le tableau dit « À vous ».</li>
                        <li><b>Taper</b> : partout ailleurs sur l’écran, dès que le tableau dit « Tapez ! ».</li>
                      </>
                    ) : (
                      <>
                        <li><b>Poser</b> : Espace, Entrée, ou clic sur votre paquet, quand le panneau dit « À VOUS ».</li>
                        <li><b>Taper</b> : Espace ou clic n'importe où sur le tableau, quand le panneau passe au vert « TAPEZ ! ».</li>
                      </>
                    )}
                    <li><b>Défi</b> : une figure posée donne des essais au suivant (Valet 1, Dame 2, Roi 3, As 4) : ce sont les plots orange.</li>
                    <li><b>Cartons</b> : vert, vous raflez ; rouge, doublé ; jaune, faux tap, une carte aux brûlées ; blanc, trop tard.</li>
                  </ul>
                  <p className="planchette__note">Pas de pause : la partie continue sur le serveur pendant que ce menu est ouvert.</p>
                </div>
              )}
              <div className="planchette__actions">
                <button type="button" className="bouton-feuille bouton-feuille--vert" onClick={() => setOpen(false)}>
                  Reprendre
                </button>
                {atTable && (
                  <button
                    type="button"
                    className="bouton-feuille"
                    onClick={() => {
                      setOpen(false);
                      leaveTable();
                    }}
                  >
                    Quitter la table
                  </button>
                )}
              </div>
              {/* Au téléphone, l'accueil n'a pas la place du crédit : il est ici, hors partie. */}
              {telephone && !atTable && <Signature />}
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
