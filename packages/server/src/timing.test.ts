import { describe, expect, it } from 'vitest';
import { HEARTBEAT_INTERVAL_MS, HEARTBEAT_TIMEOUT_MS } from '@bataillotom/engine';
import {
  TEMPO_MIN_MS,
  botFalseTaps,
  botPath,
  botPoseMs,
  botReactionMs,
  botSpots,
} from './timing.js';

describe('détection de coupure (P1-3)', () => {
  it('détecte une coupure en moins de 8 s, pas en 40 s', () => {
    // Le battement du canal : la liaison est déclarée perdue après ce silence.
    expect(HEARTBEAT_TIMEOUT_MS).toBeLessThan(8_000);
  });

  it('ne descend pas sous 3 s : un blip réseau ordinaire ne doit pas mentir non plus', () => {
    expect(HEARTBEAT_TIMEOUT_MS).toBeGreaterThan(3_000);
    // Au moins deux battements manqués avant de crier à la coupure.
    expect(HEARTBEAT_TIMEOUT_MS).toBeGreaterThan(2 * HEARTBEAT_INTERVAL_MS);
  });
});

describe('robots humains (audit des règles, n° 7)', () => {
  it('posent à un rythme irrégulier, pas au métronome', () => {
    const xs = Array.from({ length: 10_000 }, () => botPoseMs('sale'));
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
    expect(sd).toBeGreaterThan(100);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(TEMPO_MIN_MS + 50);
    expect(Math.max(...xs)).toBeLessThanOrEqual(1500);
  });

  it('tapent les sandwichs et les suites, et en ratent parfois', () => {
    const sandwich = Array.from({ length: 100 }, () => botSpots('sale', 'sandwich')).filter(Boolean).length;
    const suite = Array.from({ length: 1000 }, () => botSpots('correct', 'suite')).filter(Boolean).length;
    expect(sandwich).toBeGreaterThan(0);
    expect(suite).toBeGreaterThan(400);
    expect(suite).toBeLessThan(800);
  });

  it('font de rares faux taps', () => {
    const falseTaps = Array.from({ length: 1000 }, () => botFalseTaps('correct', true)).filter(Boolean).length;
    expect(falseTaps).toBeGreaterThan(0);
    expect(falseTaps).toBeLessThan(60);
  });

  it('voient la carte après un réseau et un affichage simulés, variés', () => {
    const paths = Array.from({ length: 1000 }, () => botPath());
    const downs = paths.map((p) => p.downMs);
    expect(Math.min(...downs)).toBeGreaterThanOrEqual(8);
    expect(Math.max(...downs)).toBeLessThanOrEqual(150);
    expect(new Set(downs).size).toBeGreaterThan(30);
    expect(paths.every((p) => p.displayMs >= 160)).toBe(true);
  });

  it('réagissent plus lentement à une suite qu’à une paire', () => {
    const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    const paire = median(Array.from({ length: 4000 }, () => botReactionMs('correct', Math.random, 'paire')));
    const suite = median(Array.from({ length: 4000 }, () => botReactionMs('correct', Math.random, 'suite')));
    expect(suite).toBeGreaterThan(paire * 1.1);
  });
});
