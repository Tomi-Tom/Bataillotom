import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App.js';
import { applyZTokens } from './anim/tokens.js';
import { qualite } from './lib/qualite/index.js';
import { prechargerCartes } from './vestiaire/cartes.js';
import { armerPremierGeste } from './audio/bruitages.js';
// Le cadre commun d'abord, la feuille du jeu ensuite : elle redéfinit les
// quatre variables `--arcade-*` et doit donc venir après.
import '@tombp/arcade/arcade.css';
import './styles.css';
import './poche.css';
import './local/local.css';

// La table des calques z, publiée en variables CSS avant le premier rendu.
applyZTokens();

/*
 * Le palier de rendu : estimé tout de suite, mesuré une seconde et demie plus
 * tard (le tableau se cuit pendant ce temps), surveillé ensuite. Un
 * changement décidé par l'automatique attend que la table soit calme : aucune
 * carte en vol, aucun gant en l'air.
 */
qualite({
  estCalme: () => document.querySelector('.flight, .claque[data-actif]') === null,
}).demarrer();

// Les 32 faces et le dos, décodés d'avance : une claque ne construit plus
// une figure de soixante chemins dans la même image (rapport de la DA).
prechargerCartes();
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
