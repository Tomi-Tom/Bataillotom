// @vitest-environment jsdom
/** Un seul téléphone : deux doigts, un seul tas, aucun serveur. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

import { DEFAULT_OPTIONS, type Card } from '@bataillotom/engine';

import { parseRoute } from '../lib/router.js';
import { EcranLocal } from './EcranLocal.js';
import { lirePartie, nouvellePartie, sauverPartie } from './partie.js';

beforeAll(() => {
  // jsdom ne connaît pas les doigts.
  class Doigt extends MouseEvent {
    pointerId: number;
    pointerType = 'touch';
    isPrimary = true;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
    }
  }
  vi.stubGlobal('PointerEvent', Doigt);
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
});

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const avancer = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const camp = (nom: string): HTMLElement => screen.getByLabelText(`Le camp de ${nom}`);
const lancerLeMatch = (bouton: RegExp): void => {
  fireEvent.click(screen.getByRole('button', { name: bouton }));
  for (let i = 0; i < 5; i += 1) avancer(600);
};

/** Une partie où Tom pose un 9, puis Léa un 9. */
function deuxNeuf(): void {
  const p = nouvellePartie(['Tom', 'Léa'], DEFAULT_OPTIONS, 7);
  const mains = p.etat.hands.map((h) => h.filter((c) => c !== '9C' && c !== '9D'));
  sauverPartie({
    ...p,
    etat: { ...p.etat, turn: 0, hands: [[...mains[0]!, '9C' as Card], [...mains[1]!, '9D' as Card]] },
  });
}
const poser = (nom: string): void => {
  const paquet = within(camp(nom)).getByRole('button');
  fireEvent.pointerDown(paquet, { pointerId: 1, button: 0 });
  fireEvent.pointerUp(paquet, { pointerId: 1, button: 0 });
};

describe('Un seul téléphone', () => {
  it('a son adresse', () => {
    expect(parseRoute('#/local')).toEqual({ name: 'local' });
  });

  it('demande les joueurs, puis pose le terrain', () => {
    render(<EcranLocal />);
    fireEvent.click(screen.getByRole('button', { name: '3 joueurs' }));
    fireEvent.change(screen.getByLabelText('Prénom du joueur 2'), { target: { value: 'Léa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Jouer' }));
    expect(screen.getAllByLabelText(/^Le camp de/)).toHaveLength(3);
    expect(camp('Léa')).toBeTruthy();
  });

  it('ne joue rien avant le coup d’envoi', () => {
    deuxNeuf();
    render(<EcranLocal />);
    poser('Tom');
    fireEvent.pointerDown(camp('Léa'));
    avancer(500);
    expect(lirePartie()?.etat.actionCount).toBe(0);
  });

  it('chacun pose avec son paquet, et la première main rafle le tas', () => {
    deuxNeuf();
    render(<EcranLocal />);
    lancerLeMatch(/envoi/);
    poser('Léa');
    expect(lirePartie()?.etat.pile).toEqual([]);
    poser('Tom');
    avancer(900);
    poser('Léa');
    expect(lirePartie()?.etat.pile).toEqual(['9C', '9D']);
    avancer(450);
    expect(within(camp('Tom')).getByText('Tapez !')).toBeTruthy();

    // Le doigt de Léa est annoncé en premier, mais Tom avait touché avant.
    const t = performance.now();
    const doigt = (nom: string, instant: number): void => {
      const e = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'timeStamp', { value: instant });
      fireEvent(camp(nom), e);
    };
    doigt('Léa', t);
    doigt('Tom', t - 9);
    avancer(60);
    expect(within(camp('Tom')).getByText('Gagné !')).toBeTruthy();
    expect(within(camp('Léa')).getByText('de 9 ms')).toBeTruthy();
    expect(lirePartie()?.bilans[0]?.tas).toBe(1);
  });

  it('se retrouve en pause après un rechargement', () => {
    deuxNeuf();
    const { unmount } = render(<EcranLocal />);
    lancerLeMatch(/envoi/);
    poser('Tom');
    avancer(300);
    unmount();
    render(<EcranLocal />);
    expect(screen.getByRole('dialog', { name: 'Pause' })).toBeTruthy();
    expect(lirePartie()?.etat.pile).toEqual(['9C']);
    lancerLeMatch(/Reprendre/);
    poser('Léa');
    expect(lirePartie()?.etat.pile).toEqual(['9C', '9D']);
  });
});
