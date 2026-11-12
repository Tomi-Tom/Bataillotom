// @vitest-environment jsdom
/**
 * Le ramassage dit la taille du tas (audit table, § 3) : un paquet de 21
 * cartes n'est plus le même vol qu'une paire.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { EMPTY_STAGE, type Stage } from '../lib/queue.js';
import { FlightLayer } from './FlightLayer.js';

afterEach(cleanup);

const boite = (left: number, top: number) => ({ left, top, width: 200, height: 300 });

function voler(stage: Partial<Stage>) {
  const props = {
    seatRect: () => boite(0, 0),
    seatNode: () => null,
    pileRect: () => boite(500, 400),
    burnedRect: () => null,
  };
  const vue = render(<FlightLayer stage={EMPTY_STAGE} {...props} />);
  vue.rerender(<FlightLayer stage={{ ...EMPTY_STAGE, ...stage }} {...props} />);
  return vue.container;
}

describe('la couche de vol', () => {
  it('fait partir les cartes qu’on voyait, et un paquet plus épais pour un gros tas', () => {
    const paire = voler({ capture: { winner: 1, count: 2, cards: ['7S', '7H'], key: 1 } });
    expect(paire.querySelectorAll('.capture__card')).toHaveLength(2);
    cleanup();
    const gros = voler({ capture: { winner: 1, count: 21, cards: ['7S', '9H', '7H'], key: 2 } });
    expect(gros.querySelectorAll('.capture__card').length).toBeGreaterThan(6);
    expect(gros.querySelectorAll('.capture__card .card--face')).toHaveLength(3);
  });

  it('fait partir la carte d’un faux tap du siège du fautif', () => {
    const c = voler({ burn: { seat: 2, key: 3 } });
    expect(c.querySelectorAll('.flight__card--burn')).toHaveLength(1);
  });
});
