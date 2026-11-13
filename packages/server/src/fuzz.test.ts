/**
 * Fuzz du vrai `RoomManager`, horloge simulée : robots à tous les sièges,
 * toutes options tirées au sort, et des taps parasites lâchés au hasard (faux
 * taps, taps tardifs, taps d'éliminés). Aucune tolérance :
 *
 * - une partie en cours a TOUJOURS une minuterie armée (sinon elle est figée) ;
 * - toute partie se termine avant vingt-quatre heures de jeu simulées.
 *
 * C'est la table entière qui est jouée — minuteries, arbitrage, robots — et
 * non le moteur seul : les blocages de l'audit (12 nov.) naissaient tous de la
 * frontière entre les deux.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { OPTION_IDS, createSeededRng, type RoomOptions } from '@bataillotom/engine';
import { RoomManager, type Room } from './rooms.js';

function mockSocket(id: string): any {
  return { id, emit: () => undefined, to: () => ({ emit: () => undefined }), join: () => undefined, leave: () => undefined, data: { roomCode: '', seat: 0 } };
}

const LEVELS = ['debonnaire', 'correct', 'sale'] as const;
/**
 * Horizon d'une partie. Sans « figures paient », avec deux jeux et le retour
 * en tapant, seule la claque fait bouger les cartes et un éliminé peut revenir
 * à chaque fenêtre : la partie est une marche au hasard, longue mais finie
 * (l'audit mesure déjà un p90 de 16 min à 8 avec 32 cartes). Vingt-quatre heures
 * simulées séparent une partie longue d'une partie qui ne peut pas finir.
 */
const HORIZON_MS = 24 * 3_600_000;

afterEach(() => {
  vi.useRealTimers();
});

function armed(room: Room): boolean {
  return (
    room.tapWindowTimer !== null ||
    room.arbitrationTimer !== null ||
    room.turnTimer !== null ||
    room.defiTimer !== null
  );
}

/** Joue une partie complète ; rend une description de l'échec, ou null. */
function playOne(players: number, seed: number): string | null {
  const pick = createSeededRng(seed * 104729 + players);
  const options = {} as Record<keyof RoomOptions, boolean>;
  for (const id of OPTION_IDS) options[id] = pick.nextInt(2) === 1;
  const level = LEVELS[pick.nextInt(LEVELS.length)]!;

  const mgr = new RoomManager();
  const host = mockSocket(`h${String(seed)}`);
  const code = mgr.createRoom(host, options, 'Hôte');
  for (let i = 1; i < players; i++) mgr.addBot(host, level);
  mgr.setReady(host, true);
  mgr.startIfReady(code);
  const room = mgr.getRoom(code)!;
  // L'hôte reste branché (sinon la table vide serait recyclée) mais un robot
  // joue à sa place : tous les sièges jouent seuls.
  room.seats[0]!.isBot = true;
  room.seats[0]!.level = level;
  (mgr as any).scheduleBots(room);

  // Taps parasites : un siège au hasard tape à un instant au hasard.
  const chaos = (): void => {
    if (!room.state || room.state.phase === 'over') return;
    const seat = pick.nextInt(players);
    (mgr as any).recordTap(room, seat, room.now());
    setTimeout(chaos, 200 + pick.nextInt(4000));
  };
  setTimeout(chaos, 1000 + pick.nextInt(3000));

  const start = Date.now();
  while (room.state && room.state.phase !== 'over') {
    if (!armed(room)) {
      const st = room.state;
      return `partie ${String(seed)} figée — phase ${st.phase}, tour ${String(st.turn)}, mains ${JSON.stringify(st.hands.map((h) => h.length))}, éliminés ${JSON.stringify(st.eliminated)}`;
    }
    if (Date.now() - start > HORIZON_MS) {
      const st = room.state;
      return `partie ${String(seed)} encore en cours après vingt-quatre heures — ${JSON.stringify(options)} ${level}, phase ${st.phase}, mains ${JSON.stringify(st.hands.map((h) => h.length))}, tas ${String(st.pile.length)}, éliminés ${JSON.stringify(st.eliminated)}, actions ${String(st.actionCount)}`;
    }
    vi.advanceTimersToNextTimer();
  }
  return null;
}

describe('Fuzz serveur sans tolérance — aucune table figée, aucune partie infinie', () => {
  for (const players of [2, 4, 8]) {
    it(`${String(players)} joueurs, 1000 parties, toutes options, taps parasites`, () => {
      vi.useFakeTimers();
      // La graine d'une table vient de son code et de l'heure (`seedCounter`) :
      // sans heure fixe, le tirage changeait à chaque lancement et une partie
      // trop longue ne se rejouait pas.
      vi.setSystemTime(new Date('2026-11-13T00:00:00Z'));
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      // Délais des robots reproductibles : un échec doit se rejouer.
      const noise = createSeededRng(players);
      vi.spyOn(Math, 'random').mockImplementation(() => noise.nextInt(1_000_000) / 1_000_000);
      const failures: string[] = [];
      for (let seed = 1; seed <= 1000; seed++) {
        const failure = playOne(players, seed);
        if (failure) failures.push(failure);
        vi.clearAllTimers();
      }
      expect(failures).toEqual([]);
    }, 300_000);
  }
});
