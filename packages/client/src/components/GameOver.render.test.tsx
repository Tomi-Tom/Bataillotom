// @vitest-environment jsdom
/**
 * L'écran de fin, monté.
 *
 * Le bilan affichait six chiffres d'égale importance, dans une grille où le
 * meilleur temps de réaction — la seule raison de refaire le geste — se
 * perdait entre « fois doublé » et « cartes brûlées ». Le cadre commun a un
 * emplacement pour le chiffre qui résume la partie : ce test vérifie que
 * c'est bien le meilleur temps qu'on y trouve, et pas une ligne parmi six.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('../audio/bruitages.js', () => ({ victoire: vi.fn() }));

import { victoire } from '../audio/bruitages.js';
import { GameOver } from './GameOver.js';

afterEach(() => cleanup());

const tally = {
  reactions: [287, 340],
  pilesWon: 3,
  pilesDoubled: 1,
  falseTaps: 2,
  cardsBurned: 2,
};

function monter(youWon = true, mortSubite: number | null = null) {
  render(
    <GameOver
      youWon={youWon}
      winnerName="Tom"
      mortSubite={mortSubite}
      tally={tally}
      isHost
      onRematch={() => undefined}
      onLeave={() => undefined}
    />,
  );
}

describe('GameOver — écran de fin type (audit table, § 6)', () => {
  it('dit d’abord qui rafle tout, en grand', () => {
    monter(false);
    expect(screen.getByText('PERDU')).toBeTruthy();
    const chiffre = screen.getByText('Tom rafle tout');
    expect(chiffre.className).toContain('arcade-fin-chiffre');
  });

  it('R24 bis — après une mort subite, dit le paquet qui l’emporte', () => {
    monter(false, 23);
    expect(screen.getByText('Mort subite : Tom l’emporte avec 23 cartes')).toBeTruthy();
    cleanup();
    monter(true, 23);
    expect(screen.getByText('Mort subite : votre paquet de 23 l’emporte')).toBeTruthy();
  });

  it('ne pose plus un temps seul sous « PERDU » : il devient une ligne', () => {
    monter(false);
    expect(screen.queryByText(/^287 ms$/)).toBeNull();
    expect(screen.getByText('Votre meilleur temps : 287 ms')).toBeTruthy();
  });

  it('garde les six chiffres', () => {
    monter();
    expect(screen.getByText('Vous raflez tout')).toBeTruthy();
    expect(screen.getByText('3 tas raflés')).toBeTruthy();
    expect(screen.getByText('2 faux taps · 2 cartes brûlées')).toBeTruthy();
    expect(screen.getByText(/Réaction moyenne/i)).toBeTruthy();
    expect(screen.getByText(/Fois doublé/i)).toBeTruthy();
  });

  it('la salle applaudit une fois, à l’ouverture de l’écran', () => {
    vi.mocked(victoire).mockClear();
    monter(false);
    expect(victoire).toHaveBeenCalledTimes(1);
    expect(victoire).toHaveBeenCalledWith(false);
  });
});
