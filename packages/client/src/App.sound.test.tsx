// @vitest-environment jsdom
/**
 * Le son de la table est celui de la collection.
 *
 * Le jeu gardait sa propre clé (`bataillotom.sound`, un booléen) : couper le
 * son ici ne coupait rien ailleurs, et revenir du hub rallumait ce qu'on
 * venait d'éteindre. Le réglage vit désormais sous la clé commune
 * `tombp.volume`, lue et écrite par `useVolume()` du paquet, et les bruitages
 * synthétisés du jeu suivent ce réglage-là.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import App from './App.js';
import { isSoundEnabled } from './anim/sound.js';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => cleanup());

describe('le son de la table', () => {
  it('se montre coupé quand le volume partagé vaut zéro', () => {
    localStorage.setItem('tombp.volume', '0.000');
    render(<App />);

    const bouton = screen.getByTitle(/son/i);
    expect(bouton.getAttribute('aria-pressed')).toBe('true');
    expect(isSoundEnabled()).toBe(false);
  });

  it('rallume les bruitages du jeu quand le volume partagé est non nul', () => {
    localStorage.setItem('tombp.volume', '0.500');
    render(<App />);

    const bouton = screen.getByTitle(/son/i);
    expect(bouton.getAttribute('aria-pressed')).toBe('false');
    expect(isSoundEnabled()).toBe(true);
  });
});
