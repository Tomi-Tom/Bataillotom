// @vitest-environment jsdom
/**
 * Les variantes, repliées (P1-6, loi 3 : « une décision par écran »).
 *
 * L'accueil déroulait les huit variantes et leurs huit phrases d'explication
 * sous le pseudo : le bouton « Créer la table » tombait à 1066 px sur un
 * écran de 844, c'est-à-dire hors de vue. Le repli les garde à un geste, et
 * remet la décision — créer ou rejoindre — au premier plan.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { DEFAULT_OPTIONS } from '@bataillotom/engine';

import { Options } from './Options.js';

afterEach(() => cleanup());

describe('Options — repliées par défaut (P1-6)', () => {
  it('cache les huit variantes derrière un repli fermé', () => {
    render(<Options options={DEFAULT_OPTIONS} onChange={() => undefined} />);

    const resume = screen.getByText(/Variantes \(\d+ active/);
    const details = resume.closest('details');
    expect(details).not.toBeNull();
    expect(details?.open ?? true).toBe(false);
  });

  it('compte les variantes actives dans le résumé, pour ne pas mentir plié', () => {
    render(
      <Options
        options={{ ...DEFAULT_OPTIONS, sandwich: true, mariage: true }}
        onChange={() => undefined}
      />,
    );

    const actives = Object.values({ ...DEFAULT_OPTIONS, sandwich: true, mariage: true }).filter(
      Boolean,
    ).length;
    expect(screen.getByText(`Variantes (${String(actives)} actives)`)).toBeTruthy();
  });
});
