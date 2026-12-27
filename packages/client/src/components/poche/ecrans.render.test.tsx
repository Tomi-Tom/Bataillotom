// @vitest-environment jsdom
/** L'accueil et le salon au téléphone : ce qui se touche, et ce que ça fait. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { DEFAULT_OPTIONS, type GameView, type SeatInfo } from '@bataillotom/engine';

const actions = vi.hoisted(() => ({
  createTable: vi.fn().mockResolvedValue('ABCD'),
  joinTable: vi.fn().mockResolvedValue('ABCD'),
  addBot: vi.fn().mockResolvedValue(1),
  removeBot: vi.fn().mockResolvedValue(undefined),
  setReady: vi.fn(),
  leaveTable: vi.fn(),
}));
vi.mock('../../lib/actions.js', () => actions);

import { useStore } from '../../lib/store.js';
import { Home } from '../../screens/Home.js';
import { Lobby } from '../../screens/Lobby.js';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.matchMedia = ((query: string) => ({
    matches: query.includes('coarse'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  useStore.setState({ connected: true, joinError: null, roomCode: 'ABCD', readyStates: [], myName: 'Tom' });
});
afterEach(() => cleanup());

const siege = (seat: number, patch: Partial<SeatInfo>): SeatInfo => ({
  seat,
  name: '',
  occupied: false,
  ready: false,
  connected: false,
  isBot: false,
  standIn: false,
  disconnectedUntil: null,
  ...patch,
});
const view = { options: DEFAULT_OPTIONS, handCounts: [] } as unknown as GameView;

describe('L’accueil au téléphone', () => {
  it('mène au nom qui manque, puis crée la table', () => {
    render(<Home />);
    const bouton = screen.getByRole('button', { name: 'Créer la table' });
    fireEvent.click(bouton);
    expect(actions.createTable).not.toHaveBeenCalled();
    const nom = screen.getByLabelText('Votre nom');
    expect(document.activeElement).toBe(nom);
    fireEvent.change(nom, { target: { value: 'Léa' } });
    fireEvent.click(bouton);
    expect(actions.createTable).toHaveBeenCalledWith('Léa', DEFAULT_OPTIONS);
  });

  it('n’ouvre pas le clavier tout seul', () => {
    render(<Home />);
    expect(document.activeElement).toBe(document.body);
  });

  it('rejoint avec un code, et garde la sortie vers l’arcade', () => {
    render(<Home initialCode="WXYZ" />);
    fireEvent.change(screen.getByLabelText('Votre nom'), { target: { value: 'Léa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la table' }));
    expect(actions.joinTable).toHaveBeenCalledWith('WXYZ', 'Léa');
    expect(screen.getByTitle(/arcade|hub/i).getAttribute('href')).toContain('TBP-005');
  });

  it('range les dix variantes dans une feuille', () => {
    render(<Home />);
    fireEvent.click(screen.getByRole('button', { name: /Variantes/ }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(10);
  });
});

describe('Un seul téléphone, depuis l’accueil', () => {
  it('se lance sans connexion', () => {
    useStore.setState({ connected: false });
    render(<Home />);
    fireEvent.click(screen.getByRole('tab', { name: 'Un seul téléphone' }));
    fireEvent.click(screen.getByRole('button', { name: 'Jouer' }));
    expect(location.hash).toBe('#/local');
    location.hash = '';
  });

  it('ne s’interpose pas sur une invitation', () => {
    render(<Home initialCode="WXYZ" />);
    expect(screen.queryByRole('tab', { name: 'Un seul téléphone' })).toBeNull();
  });
});

describe('Le salon au téléphone', () => {
  beforeEach(() => {
    useStore.setState({
      seats: [
        siege(0, { name: 'Tom', occupied: true, connected: true }),
        siege(1, { name: 'Cyrnos', occupied: true, connected: true, isBot: true, ready: true }),
        siege(2, {}),
      ],
    });
  });

  it('une place libre reçoit un robot du niveau choisi', () => {
    render(<Lobby view={view} seat={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sale bête' }));
    fireEvent.click(screen.getByRole('button', { name: /Place 3 libre/ }));
    expect(actions.addBot).toHaveBeenCalledWith('sale');
  });

  it('un robot se renvoie d’un doigt', () => {
    render(<Lobby view={view} seat={0} />);
    fireEvent.click(screen.getByRole('button', { name: /Cyrnos, robot/ }));
    expect(actions.removeBot).toHaveBeenCalledWith(1);
  });

  it('se déclare prêt, invite et quitte', () => {
    render(<Lobby view={view} seat={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Je suis prêt' }));
    expect(actions.setReady).toHaveBeenCalledWith(true);
    expect(screen.getByRole('button', { name: /Inviter à la table ABCD/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Quitter' }));
    expect(actions.leaveTable).toHaveBeenCalled();
  });
});
