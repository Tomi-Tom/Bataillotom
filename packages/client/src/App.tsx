/**
 * Racine du client : branchement du socket, choix de l'écran.
 *
 * Le client est muet : aucun calcul, aucun routeur, pas de pseudo mémorisé.
 * L'écran se déduit de l'état du store :
 * - pas de room (view null ou seat null) → Home
 * - room rejointe mais partie pas démarrée → Lobby
 * - partie en cours ou terminée → Table
 *
 * Avant le start, le serveur envoie une vue « vide » (hands = [], handCounts
 * = []) : on utilise `handCounts.length > 0` comme signal « partie démarrée ».
 * `phase === 'over'` reste affiché dans Table (écran de fin).
 */

import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';

import { bindSocket, useStore } from './lib/store.js';
import { Home } from './screens/Home.js';
import { Lobby } from './screens/Lobby.js';
import { Table } from './screens/Table.js';

export default function App() {
  // Branche le socket sur le store une fois pour toute la vie de l'app.
  useEffect(() => bindSocket(), []);

  const connected = useStore((s) => s.connected);
  const view = useStore((s) => s.view);
  const seat = useStore((s) => s.seat);
  const kickedReason = useStore((s) => s.kickedReason);

  // Détermine l'écran + sa clé d'animation.
  let screen;
  let screenKey: string;
  if (seat === null || view === null) {
    screen = <Home />;
    screenKey = 'home';
  } else if (view.handCounts.length === 0) {
    // Vue vide (hands = []) = partie pas démarrée → Lobby.
    screen = <Lobby view={view} seat={seat} />;
    screenKey = 'lobby';
  } else {
    // Partie en cours ou terminée (over reste dans Table pour l'écran de fin).
    screen = <Table view={view} seat={seat} />;
    screenKey = view.phase === 'over' ? 'table-over' : 'table';
  }

  return (
    <div className="app-root">
      <AnimatePresence mode="wait">
        <motion.div
          key={screenKey}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="app-screen"
        >
          {screen}
        </motion.div>
      </AnimatePresence>

      {/* Bande de connexion perdue. */}
      <AnimatePresence>
        {!connected && (
          <motion.div
            initial={{ y: -30 }}
            animate={{ y: 0 }}
            exit={{ y: -30 }}
            transition={{ type: 'spring', stiffness: 240, damping: 24 }}
            className="connection-banner"
          >
            Connexion perdue — reconnexion…
          </motion.div>
        )}
      </AnimatePresence>

      {/* Écran d'expulsion. */}
      <AnimatePresence>
        {kickedReason !== null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="kicked-overlay"
          >
            <div className="kicked-card">
              <p className="kicked__title">Vous avez été exclu</p>
              <p className="kicked__reason">{kickedReason}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
