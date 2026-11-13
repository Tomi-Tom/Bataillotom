import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App.js';
import { applyZTokens } from './anim/tokens.js';
import { armerPremierGeste } from './audio/bruitages.js';
// Le cadre commun d'abord, la feuille du jeu ensuite : elle redéfinit les
// quatre variables `--arcade-*` et doit donc venir après.
import '@tombp/arcade/arcade.css';
import './styles.css';

// La table des calques z, publiée en variables CSS avant le premier rendu.
applyZTokens();

// Le son ne s'ouvre qu'au premier geste : l'accueil ne charge aucun octet
// audio, le premier appui ouvre le contexte du cadre commun et la banque.
armerPremierGeste();

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Point de montage introuvable : #root');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
