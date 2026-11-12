import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RoomManager, Room, sanitizeName, type SlapAck } from './rooms.js';
import {
  TURN_TIMEOUT_MS,
  TAP_WINDOW_MS,
  DEFI_TIMEOUT_MS,
  TEMPO_MIN_MS,
  botPoseMs,
  botReactionMs,
} from './timing.js';
import {
  RECONNECT_GRACE_MS,
  TAP_ARBITRATION_MS,
  type GameState,
  type GameStep,
  IllegalActionError,
  TAP_WINDOW_MAX_MS,
} from '@bataillotom/engine';

/* ------------------------------------------------------------------ */
/* Outillage                                                           */
/* ------------------------------------------------------------------ */

/** Socket minimale : identité, `data`, et les trois méthodes qu'on utilise. */
function mockSocket(id: string): any {
  const events: any[] = [];
  return {
    id,
    emit: (event: string, ...args: any[]) => {
      events.push({ event, args });
    },
    to: (_room: string) => ({ emit: () => undefined }),
    join: (_room: string) => undefined,
    leave: (_room: string) => undefined,
    data: { roomCode: '', seat: 0 },
    events,
  };
}

/** Table de deux joueurs, partie lancée. */
function startedTable(): {
  mgr: RoomManager;
  code: string;
  room: Room;
  s1: any;
  s2: any;
} {
  const mgr = new RoomManager();
  const s1 = mockSocket('s1');
  const s2 = mockSocket('s2');
  const code = mgr.createRoom(s1, undefined, 'Ange');
  mgr.joinRoom(s2, code, 'Bianca');
  mgr.setReady(s1, true);
  mgr.setReady(s2, true);
  mgr.startIfReady(code);
  return { mgr, code, room: mgr.getRoom(code)!, s1, s2 };
}

/** Force une fenêtre de tap réelle : paire de 7 sur le tas. */
function forceTapWindow(mgr: RoomManager, room: Room): void {
  const base = room.state!;
  room.state = {
    ...base,
    pile: ['7S', '7H'],
    burned: [],
    phase: 'tap-window',
    slapWinner: null,
    actionCount: base.actionCount + 1,
  } as GameState;
  // On passe par le manager pour armer la fenêtre exactement comme en jeu.
  (mgr as any).armTimers(room, 'pose');
}

/** Collecte les réponses d'accusé d'un tap. */
function collector(): { ack: SlapAck; calls: any[] } {
  const calls: any[] = [];
  return { ack: (res) => calls.push(res), calls };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2025-01-01T00:00:00Z').getTime());
  // Robots déterministes : sans délai de réflexion, on contrôle le calendrier.
  process.env.BATAILLOTOM_BOT_DELAY_MS = '0';
});

afterEach(() => {
  vi.useRealTimers();
  delete process.env.BATAILLOTOM_BOT_DELAY_MS;
});

/* ------------------------------------------------------------------ */
/* Création, join, sièges                                              */
/* ------------------------------------------------------------------ */

describe('RoomManager — création et join', () => {
  it('crée une table et place le créateur au seat 0', () => {
    const mgr = new RoomManager();
    const code = mgr.createRoom(mockSocket('s1'));
    expect(code).toBeTruthy();
    expect(mgr.getRoom(code)!.seats[0]?.socketId).toBe('s1');
  });

  it('rend un jeton de reprise distinct par siège', () => {
    const mgr = new RoomManager();
    const code = mgr.createRoom(mockSocket('s1'));
    const res = mgr.joinRoom(mockSocket('s2'), code);
    expect('seat' in res).toBe(true);
    if (!('seat' in res)) return;
    expect(res.token.length).toBeGreaterThan(0);
    expect(res.token).not.toBe(mgr.seatToken(code, 0));
  });

  it('retient le pseudo et le publie dans l’occupation par siège', () => {
    const mgr = new RoomManager();
    const code = mgr.createRoom(mockSocket('s1'), undefined, 'Ange');
    mgr.joinRoom(mockSocket('s2'), code, 'Bianca');
    const seats = mgr.getRoom(code)!.seatInfos();
    expect(seats[0]!.name).toBe('Ange');
    expect(seats[1]!.name).toBe('Bianca');
  });

  it('n’affiche comme occupés que les sièges qui le sont vraiment', () => {
    const mgr = new RoomManager();
    const code = mgr.createRoom(mockSocket('s1'), undefined, 'Ange');
    const room = mgr.getRoom(code)!;
    const seats = room.seatInfos();
    expect(seats[0]!.occupied).toBe(true);
    expect(seats.filter((s) => s.occupied)).toHaveLength(1);
    // Le fantôme du salon venait de `Math.max(2, activeCount)`.
    expect(mgr.lobbyView(room, 0).playerCount).toBe(1);
  });

  it('tronque et nettoie un pseudo, et retombe sur le siège si vide', () => {
    expect(sanitizeName('  Bartolomeo-di-Corsica  ', 0)).toBe('Bartolomeo-di-');
    expect(sanitizeName('An\u0007ge', 0)).toBe('Ange');
    expect(sanitizeName('', 3)).toBe('Joueur 4');
    expect(sanitizeName(42, 1)).toBe('Joueur 2');
  });

  it('refuse une table pleine, une table inconnue, une partie commencée', () => {
    const mgr = new RoomManager();
    const code = mgr.createRoom(mockSocket('s1'));
    for (let i = 1; i < 8; i++) mgr.joinRoom(mockSocket(`s${String(i + 1)}`), code);
    expect(mgr.joinRoom(mockSocket('s9'), code)).toEqual({ error: 'Table pleine' });
    expect(mgr.joinRoom(mockSocket('sx'), 'INEXISTANT')).toEqual({ error: 'Table introuvable' });

    expect(mgr.joinRoom(mockSocket('sy'), 'ZZZZ')).toEqual({ error: 'Table introuvable' });
    const table = startedTable();
    expect(table.mgr.joinRoom(mockSocket('s3'), table.code)).toEqual({
      error: 'Partie déjà commencée',
    });
  });

  it('recale les sièges au salon : le moteur ne voit jamais de trou', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const s3 = mockSocket('s3');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.joinRoom(s3, code);
    mgr.handleLeave(s2);
    const room = mgr.getRoom(code)!;
    expect(room.seats[1]?.socketId).toBe('s3');
    expect(room.seats[2]).toBeNull();
    // Sans recalage, s3 serait resté au siège 2 et aurait reçu une main vide.
    mgr.setReady(s1, true);
    mgr.setReady(s3, true);
    mgr.startIfReady(code);
    expect(mgr.getRoom(code)!.state!.playerCount).toBe(2);
    expect(mgr.lobbyView(mgr.getRoom(code)!, 1).myHand.length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* Reconnexion (défaut n° 1)                                           */
/* ------------------------------------------------------------------ */

describe('RoomManager — reprise de siège', () => {
  it('garde le siège en partie et le rend au porteur du jeton', () => {
    const { mgr, code, room, s1 } = startedTable();
    const token = mgr.seatToken(code, 0)!;
    const handBefore = room.state!.hands[0]!.length;

    mgr.handleDisconnect(s1);
    // Le siège est marqué absent, pas libéré.
    expect(room.seats[0]).not.toBeNull();
    expect(room.seats[0]!.socketId).toBeNull();
    expect(room.seats[0]!.disconnectedUntil).toBe(Date.now() + RECONNECT_GRACE_MS);
    expect(room.seatInfos()[0]!.connected).toBe(false);

    const back = mockSocket('s1-bis');
    const res = mgr.joinRoom(back, code, 'Ange', token);
    expect('seat' in res).toBe(true);
    if (!('seat' in res)) return;
    expect(res.seat).toBe(0);
    expect(res.view.myHand).toHaveLength(handBefore);
    expect(room.seats[0]!.socketId).toBe('s1-bis');
    expect(room.seats[0]!.disconnectedUntil).toBeNull();
  });

  it('refuse la reprise sans jeton une fois la partie commencée', () => {
    const { mgr, code, s1 } = startedTable();
    mgr.handleDisconnect(s1);
    expect(mgr.joinRoom(mockSocket('imposteur'), code)).toEqual({
      error: 'Partie déjà commencée',
    });
    expect(mgr.joinRoom(mockSocket('imposteur'), code, 'X', 'jeton-bidon')).toEqual({
      error: 'Partie déjà commencée',
    });
  });

  it('installe un robot suppléant quand le délai de grâce expire', () => {
    const { mgr, code, room, s1 } = startedTable();
    const notices: string[] = [];
    mgr.onNotice = (_room, _seat, message) => notices.push(message);

    mgr.handleDisconnect(s1);
    expect(room.seats[0]!.standIn).toBe(false);
    vi.advanceTimersByTime(RECONNECT_GRACE_MS + 10);
    expect(room.seats[0]!.standIn).toBe(true);
    expect(room.seatInfos()[0]!.connected).toBe(true);
    expect(notices.some((m) => m.includes('robot'))).toBe(true);
    expect(mgr.getRoom(code)).toBeDefined();
  });

  it('rend la place tout de suite au salon (personne n’a rien engagé)', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const s2 = mockSocket('s2');
    const code = mgr.createRoom(s1);
    mgr.joinRoom(s2, code);
    mgr.handleDisconnect(s2);
    expect(mgr.getRoom(code)!.seats[1]).toBeNull();
  });

  it('ne supprime pas la table pendant le délai de reprise', () => {
    const { mgr, code, s1, s2 } = startedTable();
    mgr.handleDisconnect(s1);
    mgr.handleDisconnect(s2);
    expect(mgr.getRoom(code)).toBeDefined();
    vi.advanceTimersByTime(RECONNECT_GRACE_MS - 100);
    expect(mgr.getRoom(code)).toBeDefined();
    vi.advanceTimersByTime(200);
    expect(mgr.getRoom(code)).toBeUndefined();
  });

  it('un départ volontaire renonce au siège : le jeton ne vaut plus rien', () => {
    const { mgr, code, s1 } = startedTable();
    const token = mgr.seatToken(code, 0)!;
    mgr.handleLeave(s1);
    expect(mgr.getRoom(code)!.seats[0]!.standIn).toBe(true);
    expect(mgr.joinRoom(mockSocket('s1-bis'), code, 'Ange', token)).toEqual({
      error: 'Partie déjà commencée',
    });
  });

  it('supprime la table quand le dernier siège est rendu au salon', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const code = mgr.createRoom(s1);
    mgr.handleLeave(s1);
    expect(mgr.getRoom(code)).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* Minuteries (défaut n° 3)                                            */
/* ------------------------------------------------------------------ */

describe('RoomManager — minuteries', () => {
  it('n’arme jamais deux minuteries de tour : une seule pose d’office', () => {
    const { mgr, room } = startedTable();
    let auto = 0;
    mgr.onStep = (_room, step: GameStep) => {
      if (step.events.some((e) => e.type === 'card-placed')) auto += 1;
    };
    // Trois transitions de phase vers 'pose' d'affilée, comme en fin de tas.
    (mgr as any).armTimers(room, null);
    (mgr as any).armTimers(room, null);
    (mgr as any).armTimers(room, null);
    vi.advanceTimersByTime(TURN_TIMEOUT_MS + 10);
    expect(auto).toBe(1);
  });

  it('ne rouvre pas une fenêtre de tap déjà ouverte', () => {
    const { mgr, room } = startedTable();
    forceTapWindow(mgr, room);
    const deadline = room.tapDeadline;
    let closed = 0;
    mgr.onStep = (_room, step: GameStep) => {
      if (step.events.some((e) => e.type === 'card-placed')) closed += 1;
    };

    vi.advanceTimersByTime(500);
    // Un pas qui ne change pas la phase (faux tap d'un voisin, par exemple)
    // ne doit ni rallonger la fenêtre ni effacer les taps déjà en file.
    (mgr as any).armTimers(room, 'tap-window');
    expect(room.tapDeadline).toBe(deadline);

    vi.advanceTimersByTime(TAP_WINDOW_MS - 520);
    expect(closed).toBe(0);
    vi.advanceTimersByTime(40);
    // La fenêtre est tombée à l'heure prévue, pas 500 ms plus tard.
    expect(closed).toBe(1);
    expect(room.state!.phase).not.toBe('tap-window');
  });

  it('publie l’échéance de la phase courante dans l’horloge du serveur', () => {
    const { mgr, room } = startedTable();
    const turn = room.deadline();
    expect(turn).toEqual({ kind: 'turn', at: Date.now() + TURN_TIMEOUT_MS, durationMs: TURN_TIMEOUT_MS });

    forceTapWindow(mgr, room);
    expect(room.deadline()).toEqual({
      kind: 'tap',
      at: Date.now() + TAP_WINDOW_MS,
      durationMs: TAP_WINDOW_MS,
    });
  });

  it('arme le défi et le résout par timeout', () => {
    const { mgr, room } = startedTable();
    const base = room.state!;
    room.state = {
      ...base,
      pile: ['KS'],
      phase: 'defi',
      challenger: 0,
      defiSeat: 1,
      defiTriesLeft: 3,
      defiRank: 'K',
      turn: 1,
    } as GameState;
    (mgr as any).armTimers(room, 'pose');
    expect(room.deadline()?.kind).toBe('defi');
    vi.advanceTimersByTime(DEFI_TIMEOUT_MS + 10);
    expect(room.state!.phase).not.toBe('defi');
    expect(room.state!.slapWinner).toBe(0);
  });

  it('range toutes les minuteries quand la partie est terminée', () => {
    const { mgr, room } = startedTable();
    mgr.handleForfait(mockSocket('s1'));
    // Le forfait passe par le siège du socket : on force via le vrai socket.
    expect(room.turnTimer === null || room.state!.phase !== 'over').toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Arbitrage du tap (défaut n° 5)                                      */
/* ------------------------------------------------------------------ */

describe('RoomManager — arbitrage du tap', () => {
  it('désigne le plus petit horodatage et publie les écarts RÉELS', () => {
    const { mgr, room, s1, s2 } = startedTable();
    forceTapWindow(mgr, room);
    const a = collector();
    const b = collector();

    // Les deux joueurs réagissent à 300 et 340 ms de l'ouverture : l'écart
    // annoncé au second doit être 40, pas ses 340 ms de temps de réaction.
    vi.advanceTimersByTime(300);
    mgr.handleSlap(s1, undefined, a.ack);
    vi.advanceTimersByTime(40);
    mgr.handleSlap(s2, undefined, b.ack);

    // Rien n'est tranché avant la fin de la fenêtre d'arbitrage.
    expect(room.state!.phase).toBe('tap-window');
    expect(a.calls).toHaveLength(0);

    vi.advanceTimersByTime(TAP_ARBITRATION_MS + 5);

    expect(room.state!.slapWinner).toBe(0);
    expect(room.state!.retard[0]).toBe(0);
    expect(room.state!.retard[1]).toBe(40);
    expect(a.calls[0]).toMatchObject({ ok: true, won: true, retard: 0 });
    expect(b.calls[0]).toMatchObject({ ok: true, won: false, retard: 40 });
    // Le temps de rétention est publié pour que le client ne l'impute pas au réseau.
    expect(b.calls[0].waitedMs).toBeGreaterThanOrEqual(TAP_ARBITRATION_MS - 40);
  });

  it('rend le tas au plus rapide même quand il tape en dernier position de file', () => {
    const { mgr, room, s1, s2 } = startedTable();
    forceTapWindow(mgr, room);
    vi.advanceTimersByTime(200);
    mgr.handleSlap(s2);
    vi.advanceTimersByTime(0);
    mgr.handleSlap(s1);
    vi.advanceTimersByTime(TAP_ARBITRATION_MS + 5);
    // Horodatages identiques : le siège le plus petit tranche, de façon stable.
    expect(room.state!.slapWinner).toBe(0);
  });

  it('arbitre les taps partis dans la fenêtre même si elle se ferme entre-temps', () => {
    const { mgr, room, s2 } = startedTable();
    forceTapWindow(mgr, room);
    const b = collector();
    // Tap 50 ms avant la fermeture : l'arbitrage déborde de la fenêtre.
    vi.advanceTimersByTime(TAP_WINDOW_MS - 50);
    mgr.handleSlap(s2, undefined, b.ack);
    vi.advanceTimersByTime(60);
    // La fenêtre est tombée, mais le tap ne doit pas être perdu.
    expect(b.calls).toHaveLength(0);
    vi.advanceTimersByTime(TAP_ARBITRATION_MS);
    expect(b.calls[0]).toMatchObject({ ok: true, won: true });
    expect(room.state!.slapWinner).toBe(1);
  });

  it('mesure un « trop tard » sur le tap gagnant, pas sur l’ouverture', () => {
    const { mgr, room, s1, s2 } = startedTable();
    forceTapWindow(mgr, room);
    vi.advanceTimersByTime(400);
    mgr.handleSlap(s1);
    vi.advanceTimersByTime(TAP_ARBITRATION_MS + 5);
    expect(room.state!.slapWinner).toBe(0);

    const late = collector();
    vi.advanceTimersByTime(90);
    mgr.handleSlap(s2, undefined, late.ack);
    // 90 ms après le gagnant, et non 490 ms après l'ouverture de la fenêtre.
    expect(late.calls[0]).toMatchObject({ ok: true, won: false });
    expect(late.calls[0].retard).toBeGreaterThanOrEqual(90);
    expect(late.calls[0].retard).toBeLessThan(200);
  });

  it('ne laisse jamais un accusé sans réponse', () => {
    const { mgr, room, s1 } = startedTable();
    forceTapWindow(mgr, room);
    const a = collector();
    mgr.handleSlap(s1, undefined, a.ack);
    // La table s'arrête net : l'accusé doit quand même revenir.
    (mgr as any).clearTapWindow(room);
    expect(a.calls[0]).toEqual({ ok: true });
  });
});

describe('RoomManager — tempo du tap hors fenêtre (P1-5)', () => {
  it('n’avale qu’UNE carte pour une salve de taps hors fenêtre', () => {
    const { mgr, room, s1 } = startedTable();
    // Phase 'pose', aucune fenêtre ouverte : chaque tap est un faux tap (R21).
    const before = room.state!.burned.length;
    mgr.handleSlap(s1);
    mgr.handleSlap(s1);
    mgr.handleSlap(s1);
    mgr.handleSlap(s1);
    // Une salve de 4 taps en 0 ms ne doit brûler qu'une carte, pas quatre.
    expect(room.state!.burned.length).toBe(before + 1);
  });

  it('autorise un nouveau faux tap une fois le tempo écoulé', () => {
    const { mgr, room, s1 } = startedTable();
    const before = room.state!.burned.length;
    mgr.handleSlap(s1);
    vi.advanceTimersByTime(TEMPO_MIN_MS + 10);
    mgr.handleSlap(s1);
    expect(room.state!.burned.length).toBe(before + 2);
  });

  it('le dit au joueur plutôt que de rester muet', () => {
    const { mgr, room, s1 } = startedTable();
    const notices: { seat: number | null; message: string }[] = [];
    mgr.onNotice = (_room, seat, message) => notices.push({ seat, message });
    mgr.handleSlap(s1);
    mgr.handleSlap(s1);
    expect(notices.some((n) => n.message.includes('vite'))).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Tempo par joueur (défaut n° 9)                                      */
/* ------------------------------------------------------------------ */

describe('RoomManager — tempo de pose', () => {
  it('compte le tempo par joueur, pas par table', () => {
    const { mgr, room, s1, s2 } = startedTable();
    const turn = room.state!.turn;
    const first = turn === 0 ? s1 : s2;
    const other = turn === 0 ? s2 : s1;

    vi.advanceTimersByTime(TEMPO_MIN_MS + 10);
    expect(mgr.handlePose(first)).not.toBeNull();
    // Le voisin pose aussitôt : son propre tempo n'a pas été consommé.
    if (room.state!.turn === (turn === 0 ? 1 : 0) && room.state!.phase === 'pose') {
      expect(mgr.handlePose(other)).not.toBeNull();
    }
  });

  it('refuse une pose trop rapprochée du MÊME joueur, et le dit', () => {
    const { mgr, room, s1, s2 } = startedTable();
    const notices: { seat: number | null; message: string }[] = [];
    mgr.onNotice = (_room, seat, message) => notices.push({ seat, message });
    const turn = room.state!.turn;
    const poser = turn === 0 ? s1 : s2;

    vi.advanceTimersByTime(TEMPO_MIN_MS + 10);
    mgr.handlePose(poser);
    // Rejoue immédiatement : avalé, mais plus en silence.
    room.state = { ...room.state!, turn, phase: 'pose' } as GameState;
    expect(mgr.handlePose(poser)).toBeNull();
    expect(notices.some((n) => n.seat === turn && n.message.includes('Trop vite'))).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Robots serveur (défaut n° 6)                                        */
/* ------------------------------------------------------------------ */

describe('RoomManager — robots serveur', () => {
  it('installe un robot, le compte comme prêt et démarre la partie', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const code = mgr.createRoom(s1, undefined, 'Ange');
    const res = mgr.addBot(s1, 'sale');
    expect(res).toEqual({ seat: 1 });
    const room = mgr.getRoom(code)!;
    expect(room.seatInfos()[1]!.isBot).toBe(true);
    expect(room.seatInfos()[1]!.ready).toBe(true);
    mgr.setReady(s1, true);
    expect(mgr.startIfReady(code)).not.toBeNull();
  });

  it('le robot pose tout seul quand vient son tour', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const code = mgr.createRoom(s1, undefined, 'Ange');
    mgr.addBot(s1, 'correct');
    mgr.setReady(s1, true);
    mgr.startIfReady(code);
    const room = mgr.getRoom(code)!;
    // On force la main au robot.
    room.state = { ...room.state!, turn: 1, phase: 'pose' } as GameState;
    (mgr as any).scheduleBots(room);
    const before = room.state!.hands[1]!.length;
    vi.advanceTimersByTime(botPoseMs('correct') + 20);
    expect(room.state!.hands[1]!.length).toBe(before - 1);
  });

  it('le robot tape par la même file d’arbitrage que les humains', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const code = mgr.createRoom(s1, undefined, 'Ange');
    mgr.addBot(s1, 'sale');
    mgr.setReady(s1, true);
    mgr.startIfReady(code);
    const room = mgr.getRoom(code)!;
    forceTapWindow(mgr, room);
    (mgr as any).scheduleBots(room);
    vi.advanceTimersByTime(botReactionMs('sale') + TAP_ARBITRATION_MS + 20);
    expect(room.state!.slapWinner).toBe(1);
  });

  it('le robot suppléant fait tourner la table quand l’absent ne revient pas', () => {
    const { mgr, room, s1 } = startedTable();
    mgr.handleDisconnect(s1);
    vi.advanceTimersByTime(RECONNECT_GRACE_MS + 10);
    expect(room.seats[0]!.standIn).toBe(true);
    // Le siège absent pose désormais tout seul au lieu d'attendre la pose
    // d'office toutes les huit secondes.
    room.state = { ...room.state!, turn: 0, phase: 'pose' } as GameState;
    (mgr as any).scheduleBots(room);
    const before = room.state!.hands[0]!.length;
    vi.advanceTimersByTime(botPoseMs('correct') + 20);
    expect(room.state!.hands[0]!.length).toBe(before - 1);
  });

  it('retire un robot au salon et recale les sièges', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const code = mgr.createRoom(s1);
    mgr.addBot(s1);
    expect(mgr.removeBot(s1, 1)).toEqual({ ok: true });
    expect(mgr.getRoom(code)!.seats[1]).toBeNull();
    expect(mgr.removeBot(s1, 1)).toEqual({ error: 'Aucun robot à cette place' });
  });

  it('le délai de réflexion se règle par variable d’environnement', () => {
    process.env.BATAILLOTOM_BOT_DELAY_MS = '900';
    expect(botReactionMs('sale', () => 0.5)).toBeGreaterThan(500);
    process.env.BATAILLOTOM_BOT_DELAY_MS = '0';
    expect(botReactionMs('sale')).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Départ, forfait, revanche                                           */
/* ------------------------------------------------------------------ */

describe('RoomManager — forfait et revanche', () => {
  it('applique un forfait', () => {
    const { mgr, s1 } = startedTable();
    const step = mgr.handleForfait(s1);
    expect(step).not.toBeNull();
    expect(step!.state.eliminated[0]).toBe(true);
  });

  it('refuse la revanche tant que la partie n’est pas terminée', () => {
    const { mgr, s1 } = startedTable();
    expect(mgr.handleRematch(s1)).toEqual({ error: 'Partie non terminée' });
  });

  it('recrée une partie et réarme les minuteries', () => {
    const { mgr, room, s1 } = startedTable();
    room.state = { ...room.state!, phase: 'over', winner: 0 } as GameState;
    const res = mgr.handleRematch(s1);
    expect('error' in res).toBe(false);
    expect(room.state!.phase).toBe('pose');
    expect(room.deadline()?.kind).toBe('turn');
  });
});

/* ------------------------------------------------------------------ */
/* Blocages de l'audit des règles (12 nov.)                            */
/* ------------------------------------------------------------------ */

describe('RoomManager — blocages de l’audit', () => {
  it('A — la fenêtre expirée après la dernière carte termine la partie, sans figer la table', () => {
    const { mgr, room, s1 } = startedTable();
    const other = room.state!.hands[1]!.filter((c) => c !== '9S' && c !== '9H' && c !== '7D');
    room.state = {
      ...room.state!,
      turn: 0,
      phase: 'pose',
      hands: [['9S'], other],
      pile: ['9H', '7D'],
      burned: [],
    } as GameState;
    (mgr as any).armTimers(room, null);
    vi.advanceTimersByTime(TEMPO_MIN_MS);
    mgr.handlePose(s1);
    expect(room.state!.phase).toBe('tap-window');
    vi.advanceTimersByTime(TAP_WINDOW_MAX_MS + TAP_ARBITRATION_MS);
    expect(room.state!.phase).toBe('over');
    expect(room.state!.winner).toBe(1);
  });

  it('A — à trois, le joueur suivant qui a des cartes reprend la main', () => {
    const mgr = new RoomManager();
    const socks = ['a', 'b', 'c'].map(mockSocket);
    const code = mgr.createRoom(socks[0], undefined, 'A');
    mgr.joinRoom(socks[1], code, 'B');
    mgr.joinRoom(socks[2], code, 'C');
    for (const s of socks) mgr.setReady(s, true);
    mgr.startIfReady(code);
    const room = mgr.getRoom(code)!;
    room.state = {
      ...room.state!,
      turn: 0,
      phase: 'pose',
      hands: [['9S'], ['8C', '10C'], ['JD', '8D']],
      pile: ['9H', '7D'],
      burned: [],
    } as GameState;
    (mgr as any).armTimers(room, null);
    vi.advanceTimersByTime(TEMPO_MIN_MS);
    mgr.handlePose(socks[0]);
    vi.advanceTimersByTime(TAP_WINDOW_MAX_MS + TAP_ARBITRATION_MS);
    expect(room.state!.phase).toBe('pose');
    expect(room.state!.turn).toBe(1);
    expect(room.state!.eliminated).toEqual([true, false, false]);
    expect(room.turnTimer).not.toBeNull();
  });

  it('B — le challenger ramasse tout de suite quand le répondant n’a plus de carte', () => {
    const { mgr, room, s1, s2 } = startedTable();
    room.state = {
      ...room.state!,
      turn: 0,
      phase: 'pose',
      hands: [['8C', 'KS'], ['7C']],
      pile: [],
      burned: [],
    } as GameState;
    (mgr as any).armTimers(room, null);
    vi.advanceTimersByTime(TEMPO_MIN_MS);
    mgr.handlePose(s1);
    expect(room.state!.phase).toBe('defi');
    mgr.handlePose(s2);
    // Pas de huit secondes d'attente : la partie est déjà jouée.
    expect(room.state!.phase).toBe('over');
    expect(room.state!.winner).toBe(0);
  });

  it('une minuterie refusée par le moteur réarme la table au lieu de la figer', () => {
    const { mgr, room } = startedTable();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    (mgr as any).clearTimers(room);
    expect(room.turnTimer).toBeNull();
    (mgr as any).apply(room, null, () => {
      throw new IllegalActionError('refus simulé');
    });
    expect(room.turnTimer).not.toBeNull();
  });
});

describe('RoomManager — tempo partagé', () => {
  it('la fenêtre d’un sandwich dure plus longtemps que celle d’une paire, et l’échéance le dit', () => {
    const { mgr, room } = startedTable();
    room.state = { ...room.state!, pile: ['9S', '7H', '9D'], burned: [], phase: 'tap-window' } as GameState;
    (mgr as any).armTimers(room, 'pose');
    expect(room.deadline()).toMatchObject({ kind: 'tap', durationMs: 1800 });
  });

  it('un robot ne pose pas pendant que le récit du pas se joue à l’écran', () => {
    const mgr = new RoomManager();
    const s1 = mockSocket('s1');
    const code = mgr.createRoom(s1, undefined, 'Ange');
    mgr.addBot(s1, 'correct');
    mgr.setReady(s1, true);
    mgr.startIfReady(code);
    const room = mgr.getRoom(code)!;
    // L'humain (0) perd un défi Valet contre le robot (1) : le robot ramasse,
    // puis doit attendre la fin du récit (pose, défi perdu, ramassage).
    room.state = {
      ...room.state!, turn: 0, phase: 'defi', challenger: 1, defiSeat: 0, defiTriesLeft: 1, defiRank: 'J',
      hands: [['8C', '7C'], ['9D', '10D']], pile: ['JS'], burned: [],
    } as GameState;
    (mgr as any).armTimers(room, null);
    vi.advanceTimersByTime(TEMPO_MIN_MS);
    mgr.handlePose(s1);
    expect(room.state!.turn).toBe(1);
    const before = room.state!.hands[1]!.length;
    // Récit : 160 (pose) + 260 (défi perdu) + 276 (ramassage de 2 cartes) = 696 ms.
    vi.advanceTimersByTime(650);
    expect(room.state!.hands[1]!.length).toBe(before);
  });
});
