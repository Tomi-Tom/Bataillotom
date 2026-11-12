import { afterEach, describe, expect, it, vi } from 'vitest';

import { localDeadline, setClockSource } from './serverClock.js';

afterEach(() => {
  setClockSource(() => null);
  vi.useRealTimers();
});

describe('les échéances du serveur, dans l’horloge locale (audit des règles, n° 9)', () => {
  it('garde le temps restant tel que le serveur le voyait, moins le trajet', () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    // Le serveur, une minute en avance, dit : il reste 3 s.
    expect(localDeadline(73_000, 70_000, 100)).toBe(10_000 + 3_000 - 50);
  });

  it('utilise le décalage mesuré quand le battement de cœur en a un', () => {
    setClockSource(() => ({ offsetMs: 60_000, rttMs: 20 }));
    expect(localDeadline(73_000, 70_000, 100)).toBe(13_000);
  });

  it('ne repart pas plein après un rechargement', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    // Rechargé au milieu d'une fenêtre de 1500 ms : il en reste 600.
    const at = localDeadline(5_600, 5_000, 0);
    expect(at - Date.now()).toBe(600);
  });
});
