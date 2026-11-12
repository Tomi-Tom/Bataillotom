import { DEFI_TIMEOUT_MS, PACE, TEMPO_MIN_MS, TURN_TIMEOUT_MS, type BotLevel } from '@bataillotom/engine';

/**
 * Constantes temporelles et horloge du serveur.
 *
 * Le moteur est pur et sans horloge : tout le timing est de la responsabilité
 * du serveur (arbitre temporel). Ces constantes bornent les fenêtres :
 *
 * - {@link TURN_TIMEOUT_MS} : pose auto si le joueur courant ne pose pas (R28).
 * - {@link TEMPO_MIN_MS} : anti-spam pose, **par joueur** (R29).
 * - {@link TAP_WINDOW_MS} : fenêtre de tap ouverte après un déclencheur (R30).
 * - {@link DEFI_TIMEOUT_MS} : timeout d'un défi, le challenger ramasse (R31).
 *
 * `now()` est l'horloge du serveur. En pratique c'est `Date.now()` ; les tests
 * peuvent remplacer l'horloge d'une room via `Room.now` (injectable).
 */
export { TURN_TIMEOUT_MS, TEMPO_MIN_MS, DEFI_TIMEOUT_MS };
/**
 * Fenêtre d'une paire. Les autres déclencheurs durent plus longtemps : la
 * durée vient de `tapWindowMs` (moteur, `pacing.ts`), source unique du tempo.
 */
export const TAP_WINDOW_MS = PACE.tapWindowPaire;

/**
 * Ping Socket.IO : fréquence et délai avant de déclarer une connexion morte.
 *
 * Les valeurs par défaut du transport (25 000 / 20 000 ms) laissaient un
 * joueur taper dans le vide jusqu'à 40 s avant que la bannière « Liaison
 * perdue » apparaisse (P1-3), alors que le client mesure déjà un aller-retour
 * à chaque tap (R33) — la détection était à portée de main. 2 s + 5 s détecte
 * une vraie coupure sous 7 s sans faire clignoter la bannière au moindre
 * blip de réseau mobile.
 */
export const PING_INTERVAL_MS = 2000;
export const PING_TIMEOUT_MS = 5000;

/** Horloge serveur — wrapper isolé pour pouvoir le mocker dans les tests. */
export function now(): number {
  return Date.now();
}

/* ------------------------------------------------------------------ */
/* Robots                                                              */
/* ------------------------------------------------------------------ */

/**
 * Temps de réaction d'un robot au tap, par niveau, en millisecondes.
 *
 * Un robot de bataille corse, c'est une distribution de temps de réaction et
 * rien de plus : il lit la même vue que tout le monde, et son tap passe par le
 * même arbitrage. On ne triche pas — un robot qui taperait en 0 ms serait
 * imbattable et le jeu n'aurait plus d'objet.
 */
const BOT_REACTION_MS: Record<BotLevel, number> = {
  /** Il vous laisse gagner, et il le sait. */
  debonnaire: 480,
  /** Un joueur humain attentif. */
  correct: 320,
  /** Sale. Il faut être réveillé. */
  sale: 210,
};

/** Nom de la variable d'environnement qui règle le délai de réflexion. */
export const BOT_DELAY_ENV = 'BATAILLOTOM_BOT_DELAY_MS';

/**
 * Délai de réflexion d'un robot avant un tap.
 *
 * `BATAILLOTOM_BOT_DELAY_MS` remplace la valeur du niveau — pratique pour les
 * tests (`0`, réaction immédiate) comme pour une démonstration ralentie. Le
 * bruit gaussien de ±22 % évite le métronome : deux robots au même niveau ne
 * doivent pas taper à la même milliseconde, sinon l'arbitrage devient un
 * tirage au sort déguisé.
 */
export function botReactionMs(level: BotLevel, random: () => number = Math.random): number {
  const override = Number(process.env[BOT_DELAY_ENV]);
  const base = Number.isFinite(override) && override >= 0 ? override : BOT_REACTION_MS[level];
  if (base === 0) return 0;
  const u = random();
  const v = random();
  const normal = Math.sqrt(-2 * Math.log(u === 0 ? 1e-9 : u)) * Math.cos(2 * Math.PI * v);
  return Math.max(40, Math.round(base + normal * base * 0.22));
}

/**
 * Délai avant qu'un robot ne pose sa carte.
 *
 * Plancher au-dessus de {@link TEMPO_MIN_MS} : une pose plus rapprochée serait
 * avalée par l'anti-spam, et la table attendrait huit secondes une pose
 * d'office que le robot croyait avoir faite.
 */
export function botPoseMs(level: BotLevel, random: () => number = Math.random): number {
  const reaction = botReactionMs(level, random);
  return Math.max(TEMPO_MIN_MS + 60, reaction);
}
