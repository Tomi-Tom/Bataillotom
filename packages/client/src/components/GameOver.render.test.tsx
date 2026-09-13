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
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { GameOver } from './GameOver.js';

afterEach(() => cleanup());

const tally = {
  reactions: [287, 340],
  pilesWon: 3,
  pilesDoubled: 1,
  falseTaps: 2,
  cardsBurned: 2,
};

function monter(youWon = true) {
  render(
    <GameOver
      youWon={youWon}
      winnerName="Tom"
      tally={tally}
      isHost
      onRematch={() => undefined}
      onLeave={() => undefined}
    />,
  );
}

describe('GameOver — écran de fin type', () => {
  it('affiche le meilleur temps comme chiffre principal du cadre commun', () => {
    monter();
    const chiffre = screen.getByText(/^287/);
    expect(chiffre.className).toContain('arcade-fin-chiffre');
  });

  it('garde les six chiffres : trois en lignes, les autres sous le cadre', () => {
    monter();
    expect(screen.getByText('3 tas raflés')).toBeTruthy();
    expect(screen.getByText('2 faux taps')).toBeTruthy();
    expect(screen.getByText('2 cartes brûlées')).toBeTruthy();
    // Les deux qui ne tiennent pas dans les trois lignes vivent dans le
    // contenu libre, pas dans une grille de six.
    expect(screen.getByText(/Réaction moyenne/i)).toBeTruthy();
    expect(screen.getByText(/Fois doublé/i)).toBeTruthy();
  });

  it('dit qui gagne quand ce n’est pas nous', () => {
    monter(false);
    expect(screen.getByText('PERDU')).toBeTruthy();
    expect(screen.getByText(/Tom gagne/)).toBeTruthy();
  });
});
