// @vitest-environment jsdom
/**
 * L'accueil, monté : le lien de retour doit rouvrir le hub **sur la
 * cartouche du jeu** (`arcade.tombp.fr/#TBP-005`), pas sur sa première
 * cartouche. C'est le détail qui fait d'un cul-de-sac une collection.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { Home } from './Home.js';

afterEach(() => cleanup());

describe('Home — le lien retour', () => {
  it('porte l’identifiant TBP-005 vers le hub', () => {
    render(<Home />);
    const lien = screen.getByTitle(/arcade|hub/i);
    expect(lien.getAttribute('href') ?? '').toContain('TBP-005');
  });
});
