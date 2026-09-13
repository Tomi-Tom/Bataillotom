// @vitest-environment jsdom
/**
 * L'arrivée depuis le hub.
 *
 * Le hub finit sur l'écrasement du tube : l'écran se réduit à une ligne, puis
 * à un point. Le jeu commence par l'inverse — le point se rouvre en ligne,
 * puis en plein écran. Même durée, même courbe : le passage cesse d'être un
 * chargement pour devenir un geste. Le rideau se retire ensuite tout seul,
 * sans quoi il resterait par-dessus la table.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

import App from './App.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('transition d’ouverture', () => {
  it('rouvre le tube au montage, puis efface le rideau', () => {
    vi.useFakeTimers();
    render(<App />);

    const rideau = screen.getByTestId('arcade-rideau');
    expect(rideau.className).toContain('arcade-rideau--ouverture');

    // 320 ms, la durée du paquet — la même des deux côtés, sinon les deux
    // moitiés du mouvement ne se rejoignent pas.
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryByTestId('arcade-rideau')).toBeNull();
  });
});
