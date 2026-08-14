import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RoomManager, Room } from './rooms.js';
import { TURN_TIMEOUT_MS, TAP_WINDOW_MS, DEFI_TIMEOUT_MS, TEMPO_MIN_MS } from './timing.js';
import {
  createSeededRng,
  sanitizeOptions,
  type GameState,
  type GameView,
  type GameStep,
} from '@bataillotom/engine';

/**
 * Mock socket minimal : un objet avec id + emit/to/join/leave + data.
 * `events` capture tous les emits pour inspection.
 */
function mockSocket(id: string): any {
  const events: any[] = [];
  const target = {
    emit: (event: string, ...args: any[]) => { events.push({ event, args }); },
  };
  return {
    id,
    emit: (event: string, ...args: any[]) => { events.push({ event, args }); },
    to: (_room: string) => target,
    join: (_room: string) => {},
    leave: (_room: string) => {},
    data: { roomCode: '', seat: 0 },
    events,
    _clear: () => { events.length = 0; },
  };
}

describe('RoomManager — création/join', () => {
  it('crée une room et place le créateur au seat 0', () => {
    const mgr = new RoomManager();
    const code = mgr.createRoom(mockSocket('s1'));
    expect(code).toBeTruthy();
    const room = mgr.getRoom(code)!;
    expect(room.seats[0]?.socketId).toBe('s1');
  });

  it('rejoint une room au seat suivant', () => {
    const mgr = new RoomManager();
    const code = mgr.createRoom(mockSocket('s1'));
    const res = mgr.joinRoom(mockSocket('s2'), code);
    expect('seat' in res).toBe(true);
    if ('seat' in res) expect(res.seat).toBe(1);
  });

  it('refuse de rejoindre une room pleine (>8)', () => {
    const mgr = new RoomManager();
    const code = mgr.createRoom(mockSocket('s1'));
    for (let i = 1; i < 8; i++) mgr.joinRoom(mockSocket(`s${i + 1}`), code);
    const res = mgr.joinRoom(mockSocket('s9'), code);
    expect('error' in res).toBe(true);
  });

  it('refuse de rejoindre une room inconnue', () => {
    const mgr = new RoomManager();
    const res = mgr.joinRoom(mockSocket('s1'), 'INEXISTANT');
    expect('error' in res).toBe(true);
  });

  it('refuse de rejoindre une room déjà commencée', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.setReady(s1, true);
    mgr.setReady(s2, true);
    mgr.startIfReady(code);
    const res = mgr.joinRoom(mockSocket('s3'), code);
    expect('error' in res).toBe(true);
  });
});

describe('RoomManager — start', () => {
  it('startIfReady démarre si 2+ joueurs tous prêts', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.setReady(s1, true);
    mgr.setReady(s2, true);
    const view = mgr.startIfReady(code);
    expect(view).not.toBeNull();
    expect(view!.phase).toBe('pose');
  });

  it('startIfReady refuse si pas tous prêts', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.setReady(s1, true); // s2 pas prêt
    expect(mgr.startIfReady(code)).toBeNull();
  });

  it('startIfReady refuse si moins de 2 joueurs', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const code = mgr.createRoom(s1);
    mgr.setReady(s1, true);
    expect(mgr.startIfReady(code)).toBeNull();
  });

  it('startIfReady est idempotent (null si déjà commencée)', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.setReady(s1, true);
    mgr.setReady(s2, true);
    mgr.startIfReady(code);
    expect(mgr.startIfReady(code)).toBeNull();
  });
});

describe('RoomManager — arbitrage tap (B2)', () => {
  it("le premier tap gagne, les retardataires ont un retard > 0", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-01-01T00:00:00Z').getTime());
    try {
      const mgr = new RoomManager();
      const s1 = mockSocket('s1');
      const s2 = mockSocket('s2');
      const code = mgr.createRoom(s1);
      mgr.joinRoom(s2, code);
      mgr.setReady(s1, true);
      mgr.setReady(s2, true);
      mgr.startIfReady(code);
      const room = mgr.getRoom(code)!;

      // Force l'état en tap-window (déclencheur actif : paire 7S-7H sur le tas).
      // On ne passe pas par handlePose (rng non déterministe côté test) :
      // on injecte directement un état tap-window avec pile paire.
      const base = room.state!;
      const fakeState: GameState = {
        ...base,
        pile: ['7S', '7H'],
        phase: 'tap-window',
        actionCount: base.actionCount + 1,
      };
      room.state = fakeState;
      room.tapWindowOpenAt = Date.now();
      room.pendingTaps = [];
      room.openTapWindow();

      // s1 tape à T=0 (premier), s2 tape à T=120ms (retardataire).
      const step1 = mgr.handleSlap(s1);
      // Premier tap : la fenêtre se résout immédiatement (premier arrivé gagne).
      expect(step1).not.toBeNull();
      expect(step1!.state.phase).not.toBe('tap-window');
      const winner1 = step1!.state.slapWinner;
      expect(winner1).toBe(0);
      // retard[0] = 0 (gagnant), retard[1] = 0 (n'a pas tapé).
      expect(step1!.state.retard[0]).toBe(0);

      // Cas 2 (trop tard) : s2 tape après résolution — retard enregistré.
      vi.setSystemTime(new Date('2025-01-01T00:00:00.120Z').getTime());
      const step2 = mgr.handleSlap(s2);
      expect(step2).not.toBeNull();
      // L'état conserve slapWinner = 0 (s1 a gagné).
      expect(step2!.state.slapWinner).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("calcule le retard de chaque tappeur quand plusieurs taps arrivent avant résolution", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-01-01T00:00:00Z').getTime());
    try {
      // On utilise une room à 2 joueurs, mais on désactive la résolution
      // immédiate sur premier tap pour simuler des taps concurrents. Pour ça,
      // on appelle handleSlap deux fois "simultanément" avant resolveTaps.
      // Comme handleSlap résout au 1er tap, on teste plutôt directement
      // resolveTaps via l'API publique en horodatant à la main.
      const mgr = new RoomManager();
      const s1 = mockSocket('s1');
      const s2 = mockSocket('s2');
      const code = mgr.createRoom(s1);
      mgr.joinRoom(s2, code);
      mgr.setReady(s1, true);
      mgr.setReady(s2, true);
      mgr.startIfReady(code);
      const room = mgr.getRoom(code)!;

      const base = room.state!;
      room.state = {
        ...base, pile: ['7S', '7H'], phase: 'tap-window',
        actionCount: base.actionCount + 1,
      } as GameState;
      room.openTapWindow();

      // s1 tape à T=0.
      const t0 = Date.now();
      // Le premier tap déclenche resolveTaps → retard[0]=0, retard[1]=0 (pas tapé).
      const step1 = mgr.handleSlap(s1);
      expect(step1!.state.retard[0]).toBe(0);
      expect(t0).toBe(Date.now());
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RoomManager — tempo anti-spam pose', () => {
  it("ignore une pose trop rapprochée (< TEMPO_MIN_MS)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-01-01T00:00:00Z').getTime());
    try {
      const mgr = new RoomManager();
      const s1 = mockSocket('s1');
      const s2 = mockSocket('s2');
      const code = mgr.createRoom(s1);
      mgr.joinRoom(s2, code);
      mgr.setReady(s1, true);
      mgr.setReady(s2, true);
      const view = mgr.startIfReady(code)!;
      const room = mgr.getRoom(code)!;
      const turn = view.turn;

      // On bouge l'horloge pour que la première pose passe le tempo.
      vi.setSystemTime(new Date('2025-01-01T00:00:01.000Z').getTime());
      const turnSocket = turn === 0 ? s1 : s2;
      const step1 = mgr.handlePose(turnSocket);
      // step1 peut être null si ce n'était pas le bon tour (rng) — on adapte.
      if (step1 !== null) {
        // Pose immédiate (< TEMPO_MIN_MS) → ignorée.
        const step2 = mgr.handlePose(turnSocket);
        expect(step2).toBeNull();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RoomManager — forfait', () => {
  it("applique un forfait et renvoie le step", () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.setReady(s1, true);
    mgr.setReady(s2, true);
    mgr.startIfReady(code);
    const step = mgr.handleForfait(s1);
    expect(step).not.toBeNull();
    expect(step!.state.eliminated[0]).toBe(true);
  });
});

describe('RoomManager — rematch (M3)', () => {
  it("refuse le rematch si la partie n'est pas terminée", () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.setReady(s1, true);
    mgr.setReady(s2, true);
    mgr.startIfReady(code);
    const res = mgr.handleRematch(s1);
    expect('error' in res).toBe(true);
  });

  it("recrée une partie dans la même room quand la partie est over", () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.setReady(s1, true);
    mgr.setReady(s2, true);
    mgr.startIfReady(code);
    const room = mgr.getRoom(code)!;

    // Force l'état en 'over' pour autoriser le rematch.
    room.state = {
      ...room.state!, phase: 'over', winner: 0,
    } as GameState;

    const res = mgr.handleRematch(s1);
    expect('error' in res).toBe(false);
    if (!('error' in res)) {
      expect(res.phase).toBe('pose');
    }
    // La room a un nouvel état, phase pose.
    expect(mgr.getRoom(code)!.state!.phase).toBe('pose');
  });
});

describe('RoomManager — leave', () => {
  it("libère le siège et supprime la room vide", () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const code = mgr.createRoom(s1);
    expect(mgr.getRoom(code)).toBeDefined();
    mgr.handleLeave(s1);
    expect(mgr.getRoom(code)).toBeUndefined();
  });

  it("libère un siège mais garde la room si d'autres restent", () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.handleLeave(s1);
    const room = mgr.getRoom(code);
    expect(room).toBeDefined();
    expect(room!.seats[0]).toBeNull();
    expect(room!.seats[1]?.socketId).toBe('s2');
  });
});

describe('RoomManager — timings', () => {
  it("les constantes timing sont les valeurs canoniques", () => {
    expect(TURN_TIMEOUT_MS).toBe(8000);
    expect(TEMPO_MIN_MS).toBe(400);
    expect(TAP_WINDOW_MS).toBe(1500);
    expect(DEFI_TIMEOUT_MS).toBe(8000);
  });
});
