import { PACE } from '@bataillotom/engine';
import { describe, expect, it } from 'vitest';

import {
  CLOCK_RESYNC_MS,
  RTT_SAMPLES,
  deadlineFrom,
  elapsedRatio,
  medianRtt,
  nextClockOffset,
  pingTone,
  pushRtt,
  remainingMs,
} from './clock.js';

describe('décalage d’horloge', () => {
  it('s’ancre sur la première mesure', () => {
    expect(nextClockOffset(null, 1_000_000, 900_000)).toBe(100_000);
  });

  // Un décompte qui sautille d'une demi-seconde en arrière est pire qu'un
  // décompte un peu faux.
  it('ignore les variations de latence', () => {
    const anchored = nextClockOffset(null, 1_000_000, 900_000);
    expect(nextClockOffset(anchored, 1_000_500, 900_000)).toBe(anchored);
  });

  it('se réancre quand l’écart devient visible', () => {
    const anchored = nextClockOffset(null, 1_000_000, 900_000);
    expect(nextClockOffset(anchored, 1_000_000 + CLOCK_RESYNC_MS + 1, 900_000)).toBe(
      100_000 + CLOCK_RESYNC_MS + 1,
    );
  });

  it('se réancre aussi quand la machine part en avance', () => {
    const anchored = nextClockOffset(null, 1_000_000, 900_000);
    expect(nextClockOffset(anchored, 1_000_000, 900_000 + CLOCK_RESYNC_MS + 1)).toBe(
      100_000 - CLOCK_RESYNC_MS - 1,
    );
  });
});

describe('temps restant', () => {
  it('compare l’échéance à l’horloge corrigée, jamais à celle de la machine', () => {
    const offset = nextClockOffset(null, 1_000_000, 900_000);
    expect(remainingMs(1_001_500, offset, 900_000)).toBe(1_500);
  });

  it('ne descend jamais sous zéro', () => {
    expect(remainingMs(1_000_000, 0, 1_005_000)).toBe(0);
  });

  it('vaut zéro quand il n’y a rien à décompter', () => {
    expect(remainingMs(null, 4_200, 900_000)).toBe(0);
  });

  it('tolère une horloge pas encore ancrée', () => {
    expect(remainingMs(1_000_000, null, 999_000)).toBe(1_000);
  });
});

describe('part écoulée', () => {
  it('va de zéro à un sur la fenêtre de tap', () => {
    expect(elapsedRatio(1_001_500, PACE.tapWindowPaire, 0, 1_000_000)).toBe(0);
    expect(elapsedRatio(1_001_500, PACE.tapWindowPaire, 0, 1_000_750)).toBeCloseTo(0.5);
    expect(elapsedRatio(1_001_500, PACE.tapWindowPaire, 0, 1_001_500)).toBe(1);
  });

  it('reste bornée après l’échéance', () => {
    expect(elapsedRatio(1_001_500, PACE.tapWindowPaire, 0, 1_009_000)).toBe(1);
  });

  // Un anneau absent vaut mieux qu'un anneau qui ment ; et dans un jeu de
  // réflexe, un anneau qui ment coûte un tas.
  it('rend zéro sans durée pleine connue', () => {
    expect(elapsedRatio(1_001_500, null, 0, 1_000_750)).toBe(0);
    expect(elapsedRatio(null, PACE.tapWindowPaire, 0, 1_000_750)).toBe(0);
  });
});

describe('échéance estimée à la réception', () => {
  /**
   * Le protocole ne transporte pas `serverNow` : la fenêtre est ancrée à la
   * réception, moins la moitié de l'aller-retour, parce que le paquet a mis ce
   * temps-là à venir. La barre est donc toujours un peu en avance sur le
   * serveur — jamais en retard, ce qui est le bon sens du côté que le joueur
   * ne contrôle pas.
   */
  it('retire la moitié de l’aller-retour', () => {
    expect(deadlineFrom(10_000, PACE.tapWindowPaire, 80)).toBe(10_000 - 40 + PACE.tapWindowPaire);
  });

  it('ignore une mesure aberrante négative', () => {
    expect(deadlineFrom(10_000, PACE.tapWindowPaire, -50)).toBe(10_000 + PACE.tapWindowPaire);
  });

  it('n’est jamais plus tardive que la fenêtre pleine', () => {
    expect(deadlineFrom(0, PACE.tapWindowPaire, 200)).toBeLessThanOrEqual(PACE.tapWindowPaire);
  });
});

describe('aller-retour', () => {
  it('garde une fenêtre glissante', () => {
    let samples: number[] = [];
    for (let i = 0; i < RTT_SAMPLES + 3; i++) samples = pushRtt(samples, i);
    expect(samples).toHaveLength(RTT_SAMPLES);
    expect(samples[0]).toBe(3);
  });

  it('rejette une mesure impossible', () => {
    expect(pushRtt([12], -1)).toEqual([12]);
    expect(pushRtt([12], Number.NaN)).toEqual([12]);
  });

  // Une réémission TCP ou un ramasse-miettes ne doit pas déplacer le point.
  it('résiste à une mesure aberrante', () => {
    expect(medianRtt([30, 32, 900, 28, 31])).toBe(31);
  });

  it('moyenne les deux du milieu sur un nombre pair', () => {
    expect(medianRtt([10, 20, 30, 40])).toBe(25);
  });

  it('ne prétend rien tant qu’on n’a pas mesuré', () => {
    expect(medianRtt([])).toBeNull();
    expect(pingTone(null)).toBe('inconnu');
  });

  it('range la latence en trois seuils', () => {
    expect(pingTone(20)).toBe('bon');
    expect(pingTone(120)).toBe('moyen');
    expect(pingTone(400)).toBe('mauvais');
  });
});
