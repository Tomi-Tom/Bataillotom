// @vitest-environment jsdom
/**
 * Le salon, monté.
 *
 * Le code de la table était une ligne parmi d'autres, sous un libellé « Lien
 * d'invitation » : on le dictait à l'oral, en épelant. C'est pourtant la seule
 * chose qu'un salon ait à faire — porter quatre lettres jusqu'à quelqu'un qui
 * n'est pas là. Il devient la pièce maîtresse de l'écran, et les sièges se
 * compactent en grille pour lui laisser le haut.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { DEFAULT_OPTIONS, type GameView } from '@bataillotom/engine';

import { useStore } from '../lib/store.js';
import { Lobby } from './Lobby.js';

afterEach(() => cleanup());

const view = { options: DEFAULT_OPTIONS, handCounts: [] } as unknown as GameView;

describe('Lobby — le code, en très grand', () => {
  it('rend le code de la table comme pièce maîtresse', () => {
    useStore.setState({ roomCode: 'ABCD', seats: [], readyStates: [] });
    render(<Lobby view={view} seat={0} />);

    const code = screen.getByText('ABCD');
    expect(code.className).toContain('lobby__code--big');
  });

  it('range les sièges en grille compacte, pas en pile de lignes', () => {
    useStore.setState({ roomCode: 'ABCD', seats: [], readyStates: [] });
    const { container } = render(<Lobby view={view} seat={0} />);

    const sieges = container.querySelector('.lobby__seats');
    expect(sieges?.className).toContain('lobby__seats--compact');
  });
});
