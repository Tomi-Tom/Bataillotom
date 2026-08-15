/**
 * Les robots de salon.
 *
 * Un jeu de deux à huit joueurs en ligne échoue toujours sur le même point : à
 * 23 h, il n'y a personne. Le moteur expose déjà `chooseAction(view, seat)`,
 * testé — et un `grep` sur le serveur et le client n'en trouvait aucune
 * utilisation. C'était le meilleur rapport valeur/effort de tout le chantier.
 *
 * ── Pourquoi le robot vit ici et pas sur le serveur ────────────────────────
 *
 * Le serveur de Bataillotom n'a pas de notion de siège automatique : un siège
 * est une `socket.id`, point. On ne touche ni au moteur ni au serveur, donc un
 * robot est **un client de plus**, ouvert depuis cet onglet : sa propre
 * connexion, son propre siège, ses propres accusés. Le serveur ne voit qu'un
 * joueur ordinaire, ce qui est la seule façon honnête de faire sans le
 * modifier.
 *
 * Conséquence à connaître, et affichée dans le salon : les robots vivent aussi
 * longtemps que l'onglet qui les a ouverts. Le vrai correctif — dix lignes de
 * serveur qui instancient `chooseAction` sur un siège virtuel — reste à
 * écrire de l'autre côté.
 *
 * Un robot de bataille corse, c'est une distribution de temps de réaction et
 * rien de plus. On ne triche pas : il lit la même vue que tout le monde, via
 * le même protocole, et son tap part par le même chemin.
 */

import { chooseAction, type GameEvent, type GameView } from '@bataillotom/engine';

import { createSocket, type GameSocket } from './socket.js';

export type BotLevel = 'debonnaire' | 'correct' | 'sale';

/** Temps de réaction moyen d'un robot, en millisecondes. */
const REACTION_MS: Record<BotLevel, number> = {
  /** Il vous laisse gagner, et il le sait. */
  debonnaire: 480,
  /** Un joueur humain attentif. */
  correct: 320,
  /** Sale. Il faut être réveillé. */
  sale: 210,
};

export const BOT_LEVEL_LABEL: Record<BotLevel, string> = {
  debonnaire: 'Débonnaire · 480 ms',
  correct: 'Correct · 320 ms',
  sale: 'Sale · 210 ms',
};

/**
 * Délai de pose d'un robot.
 *
 * Plancher à 460 ms parce que le serveur ignore silencieusement deux poses
 * séparées de moins de `TEMPO_MIN_MS = 400` — et ce tempo est partagé par
 * toute la room au lieu d'être par joueur (R29 dit « du même joueur »). Un
 * robot trop pressé se ferait donc avaler sa pose sans le moindre retour, et
 * la table attendrait huit secondes une pose d'office.
 */
const POSE_MIN_MS = 460;
const POSE_SPREAD_MS = 340;

/** Cadence de réflexion. Assez fine pour ne pas rater une fenêtre de 1500 ms. */
const TICK_MS = 90;

/** Écart-type relatif du temps de réaction : un robot n'est pas un métronome. */
function jitter(mean: number): number {
  const u = Math.random();
  const v = Math.random();
  const normal = Math.sqrt(-2 * Math.log(u === 0 ? 1e-9 : u)) * Math.cos(2 * Math.PI * v);
  return Math.max(60, mean + normal * mean * 0.22);
}

export interface Bot {
  readonly level: BotLevel;
  seat: number | null;
  close: () => void;
}

const bots: Bot[] = [];

/** Les sièges tenus par un robot ouvert depuis cet onglet. */
export function botSeats(): number[] {
  return bots.map((bot) => bot.seat).filter((seat): seat is number => seat !== null);
}

/**
 * Installe un robot à une table.
 *
 * Rend son siège, ou `undefined` si le serveur a refusé (table pleine, partie
 * déjà commencée). Le refus est rendu tel quel : c'est l'appelant qui décide
 * quoi en dire au joueur.
 */
export function addBot(
  code: string,
  level: BotLevel,
  onSeats: (seats: number[]) => void,
): Promise<number | undefined> {
  return new Promise((resolve) => {
    const socket: GameSocket = createSocket();
    const bot: Bot = {
      level,
      seat: null,
      close: () => {
        socket.emit('room:leave');
        socket.disconnect();
      },
    };

    let view: GameView | null = null;
    let ready: boolean[] = [];
    /** Instant où la fenêtre de tap courante s'est ouverte, côté robot. */
    let windowAt = 0;
    /** Clé de la fenêtre déjà tapée : un robot ne tape qu'une fois par fenêtre. */
    let tapped = -1;
    let nextPoseAt = 0;
    let settled = false;

    const remember = (next: GameView): void => {
      if (view === null || view.phase !== 'tap-window') {
        if (next.phase === 'tap-window') {
          windowAt = Date.now();
        }
      }
      view = next;
    };

    socket.on('connect', () => {
      socket.emit('room:join', { roomCode: code.toUpperCase() }, (res) => {
        if (!res.ok) {
          socket.disconnect();
          if (!settled) {
            settled = true;
            resolve(undefined);
          }
          return;
        }
        bot.seat = res.seat;
        remember(res.view);
        bots.push(bot);
        onSeats(botSeats());
        socket.emit('room:ready', { ready: true });
        if (!settled) {
          settled = true;
          resolve(res.seat);
        }
      });
    });

    socket.on('room:state', (payload: { code: string; view: GameView; ready: boolean[] }) => {
      remember(payload.view);
      ready = payload.ready;
    });

    socket.on('game:event', (payload: { event: GameEvent; view: GameView }) => {
      remember(payload.view);
    });

    socket.on('game:over', (payload: { view: GameView }) => {
      remember(payload.view);
    });

    const timer = setInterval(() => {
      const seat = bot.seat;
      const current = view;
      if (seat === null || current === null) return;

      // Le serveur ne diffuse pas la vue de départ quand la liste d'évènements
      // est vide : tant que la partie n'a pas commencé pour nous alors que
      // tout le monde est prêt, on redemande l'état. Voir `actions.resync`.
      if (current.handCounts.length === 0) {
        if (ready.length > 0 && ready.filter(Boolean).length >= 2) {
          socket.emit('room:ready', { ready: true });
        }
        return;
      }

      const action = chooseAction(current, seat);
      if (action === null) return;

      const now = Date.now();
      if (action.type === 'slap') {
        if (tapped === current.actionCount) return;
        if (now - windowAt < jitter(REACTION_MS[level])) return;
        tapped = current.actionCount;
        socket.emit('game:slap', {}, () => undefined);
        return;
      }

      if (action.type === 'pose') {
        if (now < nextPoseAt) return;
        nextPoseAt = now + POSE_MIN_MS + Math.random() * POSE_SPREAD_MS;
        socket.emit('game:pose');
      }
    }, TICK_MS);

    socket.on('disconnect', () => {
      clearInterval(timer);
    });

    const close = bot.close;
    bot.close = () => {
      clearInterval(timer);
      close();
      const index = bots.indexOf(bot);
      if (index >= 0) bots.splice(index, 1);
      onSeats(botSeats());
    };
  });
}

/** Renvoie tous les robots de cet onglet. Appelé en quittant la table. */
export function closeBots(): void {
  for (const bot of [...bots]) bot.close();
  bots.length = 0;
}

/** Nombre de robots installés depuis cet onglet. */
export function botCount(): number {
  return bots.length;
}
