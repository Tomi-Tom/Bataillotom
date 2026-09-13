import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App.js';
// Le cadre commun d'abord, la feuille du jeu ensuite : elle redéfinit les
// quatre variables `--arcade-*` et doit donc venir après.
import '@tombp/arcade/arcade.css';
import './styles.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Point de montage introuvable : #root');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
