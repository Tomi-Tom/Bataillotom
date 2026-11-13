// @vitest-environment jsdom
/**
 * Le son de la table : le bouton de la collection, et l'ambiance.
 *
 * Le volume vit sous la clé commune `tombp.volume` (`useVolume()` du paquet) ;
 * les vrais bruitages du jeu passent par le bus du paquet, donc couper le son
 * les coupe sans que le jeu ait à le savoir. À côté, l'interrupteur
 * « Ambiance » (le feu), coupé par défaut et mémorisé par appareil.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import App from './App.js';
import { CLE_AMBIANCE } from './audio/ambiance.js';

let fetchEspion: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  fetchEspion = vi.fn(() => Promise.reject(new Error('pas de réseau en test')));
  vi.stubGlobal('fetch', fetchEspion);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('le son de la table', () => {
  it('se montre coupé quand le volume partagé vaut zéro', () => {
    localStorage.setItem('tombp.volume', '0.000');
    render(<App />);
    expect(screen.getByTitle(/réactiver le son/i).getAttribute('aria-pressed')).toBe('true');
  });

  it('l’accueil ne télécharge aucun son', () => {
    render(<App />);
    const sons = fetchEspion.mock.calls.filter(([url]) => String(url).includes('/sounds/'));
    expect(sons).toEqual([]);
  });
});

describe('l’interrupteur « Ambiance »', () => {
  it('est coupé par défaut', () => {
    render(<App />);
    expect(screen.getByRole('button', { name: 'Ambiance' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('se mémorise d’une visite à l’autre', () => {
    const { unmount } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Ambiance' }));
    expect(screen.getByRole('button', { name: 'Ambiance' }).getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem(CLE_AMBIANCE)).toBe('oui');

    unmount();
    render(<App />);
    expect(screen.getByRole('button', { name: 'Ambiance' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Ambiance' }));
    expect(localStorage.getItem(CLE_AMBIANCE)).toBe('non');
  });
});
