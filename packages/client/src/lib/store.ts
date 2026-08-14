/**
 * État client — store zustand.
 *
 * Le serveur est autoritaire : le client est muet. L'état local ne fait que
 * refléter les vues (`GameView`) poussées par le serveur via `room:state` et
 * `game:event`, et exposer les actions (`pose`, `slap`, `rematch`…) qui
 * émettent vers le serveur. Aucune logique de jeu ici — tout vient du serveur
 * via `viewFor` projeté par siège.
 *
 * `slapFeedback` est la seule chose qui n'est pas synchronisée : le ack
 * `game:slap` renvoie immédiatement `{ won, retard }` pour le ressenti
 * instantané (feature signature « +127 ms ») avant le `game:event` suivant.
 * On l'affiche dans le RetardBadge puis il s'efface après 2 s.
 */

import { create } from 'zustand';

import type { GameEvent, GameView, RoomOptions } from '@bataillotom/engine';

import { socket } from './socket.js';

/**
 * Retard affiché au tap, venant du ack `game:slap`.
 * `won: true` → gagnant (badge vert « GAGNÉ ! »), `retard: 0`.
 * `won: false` → retardataire (badge rouge « +X ms »).
 */
export interface SlapFeedback {
  /**true si le tappeur a gagné le tas. */
  readonly won: boolean;
  /** Retard en ms (0 pour le gagnant, > 0 pour les retardataires). */
  readonly retard: number;
  /** Horodatage de réception (pour déclencher l'animation puis l'effacement). */
  readonly at: number;
}

export interface Notice {
  readonly id: number;
  readonly message: string;
  readonly tone: 'info' | 'error';
}

export interface StoreState {
  /**true si le socket est connecté au serveur. */
  connected: boolean;
  /** Vue courante projetée pour CE siège (autorité serveur). */
  view: GameView | null;
  /** Siège attribué par le serveur au join. */
  seat: number | null;
  /** Code de la room rejointe. */
  roomCode: string | null;
  /** États prêts par siège (venant de `room:state`). */
  readyStates: boolean[];
  /** Dernier ack slap pour le RetardBadge (effacé après 2 s). */
  slapFeedback: SlapFeedback | null;
  /** Raison d'expulsion reçue via `kicked`, ou null. */
  kickedReason: string | null;
  /** Notifications éphémères (erreurs d'action, info). */
  notices: Notice[];

  // --- Mutateurs internes ---
  setConnected: (connected: boolean) => void;
  setView: (view: GameView) => void;
  setReadyStates: (ready: boolean[]) => void;
  setSlapFeedback: (feedback: SlapFeedback | null) => void;
  clearSlapFeedback: () => void;
  setKicked: (reason: string) => void;
  pushNotice: (message: string, tone?: 'info' | 'error') => void;
  dismissNotice: (id: number) => void;
  reset: () => void;

  // --- Actions (émissions vers le serveur) ---
  createRoom: (options?: RoomOptions) => Promise<void>;
  joinRoom: (roomCode: string, options?: RoomOptions) => Promise<void>;
  setReady: (ready: boolean) => Promise<void>;
  pose: () => void;
  slap: () => void;
  rematch: (options?: RoomOptions) => Promise<void>;
  leave: () => void;
}

/** Au-delà, les messages se recouvrent au lieu de s'informer. */
const MAX_NOTICES = 3;
/** Durée d'affichage du RetardBadge avant effacement. */
const SLAP_FEEDBACK_MS = 2_000;

let sequence = 0;
const nextId = (): number => (sequence += 1);

let slapTimer: ReturnType<typeof setTimeout> | null = null;

function notify(message: string): void {
  useStore.getState().pushNotice(message, 'error');
}

/** Démarre (ou redémarre) le minuteur d'effacement du RetardBadge. */
function armSlapFeedbackTimer(): void {
  if (slapTimer !== null) clearTimeout(slapTimer);
  slapTimer = setTimeout(() => {
    useStore.getState().clearSlapFeedback();
    slapTimer = null;
  }, SLAP_FEEDBACK_MS);
}

export const useStore = create<StoreState>((set, get) => ({
  connected: false,
  view: null,
  seat: null,
  roomCode: null,
  readyStates: [],
  slapFeedback: null,
  kickedReason: null,
  notices: [],

  setConnected: (connected) => set({ connected }),
  setView: (view) => set({ view }),
  setReadyStates: (readyStates) => set({ readyStates }),
  setSlapFeedback: (slapFeedback) => {
    set({ slapFeedback });
    if (slapFeedback !== null) armSlapFeedbackTimer();
  },
  clearSlapFeedback: () => set({ slapFeedback: null }),
  setKicked: (reason) => set({ kickedReason: reason }),
  pushNotice: (message, tone = 'info') =>
    set((state) => {
      const last = state.notices[state.notices.length - 1];
      // Un joueur qui s'acharne sur une action interdite ne doit pas noyer
      // l'écran : on ignore la répétition immédiate.
      if (last && last.message === message) return state;
      return { notices: [...state.notices, { id: nextId(), message, tone }].slice(-MAX_NOTICES) };
    }),
  dismissNotice: (id) => set((state) => ({ notices: state.notices.filter((n) => n.id !== id) })),
  reset: () => {
    if (slapTimer !== null) {
      clearTimeout(slapTimer);
      slapTimer = null;
    }
    set({ view: null, seat: null, roomCode: null, readyStates: [], slapFeedback: null, kickedReason: null });
  },

  // --- Actions ---

  createRoom: async (options) => {
    // roomCode vide → le serveur crée une room (seat 0). Le ack porte le code
    // généré par le serveur : c'est la seule source de vérité pour le créateur
    // (qui n'a pas saisi de code). On ne mémorise plus null.
    try {
      socket.emit('room:join', { roomCode: '', options }, (res) => {
        if (!res.ok) {
          notify(res.error);
          return;
        }
        set({ seat: res.seat, roomCode: res.code, view: res.view });
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Création impossible');
    }
  },

  joinRoom: async (roomCode, options) => {
    const normalized = roomCode.trim().toUpperCase();
    if (normalized.length === 0) {
      notify('Code de room vide');
      return;
    }
    try {
      socket.emit('room:join', { roomCode: normalized, options }, (res) => {
        if (!res.ok) {
          notify(res.error);
          return;
        }
        // Source unique : le ack serveur. Le joiner avait saisi `normalized`,
        // mais on prend `res.code` pour uniformité (et tolérer un éventuel
        // normalisation côté serveur à l'avenir).
        set({ seat: res.seat, roomCode: res.code, view: res.view });
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Rejoin impossible');
    }
  },

  setReady: async (ready) => {
    try {
      socket.emit('room:ready', { ready });
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Action impossible');
    }
  },

  pose: () => {
    // Pas d'ack : le résultat arrive via game:event.
    socket.emit('game:pose');
  },

  slap: () => {
    // ack renvoie { ok, won, retard } (ou { ok } seul si rien appliqué).
    socket.emit('game:slap', {}, (res) => {
      if (!res.ok) {
        notify(res.error);
        return;
      }
      // Si le ack porte won + retard, on affiche le badge immédiat.
      if ('won' in res) {
        get().setSlapFeedback({ won: res.won, retard: res.retard, at: Date.now() });
      }
    });
  },

  rematch: async (options) => {
    try {
      socket.emit('room:rematch', options ? { options } : {}, (res) => {
        if (!res.ok) {
          notify(res.error);
          return;
        }
        set({ view: res.view, slapFeedback: null });
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Rematch impossible');
    }
  },

  leave: () => {
    socket.emit('room:leave');
    get().reset();
  },
}));

/**
 * Branche les listeners du socket sur le store. À appeler une fois au montage
 * de l'app (dans App.tsx via useEffect).
 *
 - room:state → met à jour roomCode + view + ready.
 - game:event → met à jour view (vue déjà projetée par siège côté serveur).
 - game:over → met à jour view (phase 'over', winner).
 - room:leave → notification (un siège a quitté).
 - kicked → reason affichée.
 - connect / disconnect → flag connected.
 */
export function bindSocket(store = useStore): () => void {
  const onRoomState = (payload: { code: string; view: GameView; ready: boolean[] }) => {
    // `code` dans room:state : le créateur (seat 0) le reçoit ici aussi, au cas
    // où le ack de room:join serait arrivé avant l'abonnement (race au bind).
    // On l'écrase systématiquement — source unique = serveur.
    store.setState({ roomCode: payload.code, view: payload.view, readyStates: payload.ready });
  };
  const onGameEvent = (payload: { event: GameEvent; view: GameView }) => {
    store.setState({ view: payload.view });
  };
  const onGameOver = (payload: { view: GameView }) => {
    store.setState({ view: payload.view });
  };
  const onRoomLeave = (payload: { seat: number }) => {
    store.getState().pushNotice(`Joueur ${payload.seat} a quitté la room.`, 'info');
  };
  const onKicked = (payload: { reason: string }) => {
    store.getState().setKicked(payload.reason);
  };
  const onConnect = () => store.getState().setConnected(true);
  const onDisconnect = () => store.getState().setConnected(false);

  socket.on('room:state', onRoomState);
  socket.on('game:event', onGameEvent);
  socket.on('game:over', onGameOver);
  socket.on('room:leave', onRoomLeave);
  socket.on('kicked', onKicked);
  socket.on('connect', onConnect);
  socket.on('disconnect', onDisconnect);
  // État initial : si le socket était déjà connecté au bind.
  store.getState().setConnected(socket.connected);

  return () => {
    socket.off('room:state', onRoomState);
    socket.off('game:event', onGameEvent);
    socket.off('game:over', onGameOver);
    socket.off('room:leave', onRoomLeave);
    socket.off('kicked', onKicked);
    socket.off('connect', onConnect);
    socket.off('disconnect', onDisconnect);
  };
}
