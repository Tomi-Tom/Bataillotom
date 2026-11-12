import {
  DEFI_TIMEOUT_MS,
  PACE,
  POSE_MS,
  TAP_MIN_REACTION_MS,
  TEMPO_MIN_MS,
  TURN_TIMEOUT_MS,
  type BotLevel,
  type TriggerKind,
} from '@bataillotom/engine';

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

/*
 * Un robot de bataille corse joue comme un humain moyen de son niveau :
 *
 * - il voit la carte **après** un aller réseau et son affichage, réagit, et
 *   son tap repart par le réseau — exactement le trajet d'un humain. Son tap
 *   porte, comme celui d'un client, l'heure de la carte vue et celle du doigt,
 *   et passe par le même arbitrage compensé ;
 * - il ne repère pas tout : une paire presque toujours, un sandwich souvent,
 *   une suite une fois sur deux, selon son niveau ;
 * - il se trompe parfois (faux tap), surtout quand le tas « ressemble » ;
 * - il pose à un rythme irrégulier, un peu plus lent juste après avoir perdu
 *   une claque.
 *
 * Avant : réaction comptée depuis l'ouverture côté serveur, sans réseau, sur
 * les seules paires, sans jamais d'erreur, et pose au métronome (460 ms). Un
 * humain moyen gagnait 4 claques sur 100 contre un « correct ».
 */

/** Réaction pure (carte lisible → doigt), médiane par niveau, sur une paire. */
export const BOT_REACTION_MS: Record<BotLevel, number> = {
  /** Il vous laisse gagner, et il le sait. */
  debonnaire: 520,
  /** Un joueur attentif, ni plus ni moins. */
  correct: 390,
  /** Sale. Il faut être réveillé. */
  sale: 310,
};

/** Dispersion log-normale de la réaction (σ). */
const REACTION_SIGMA = 0.22;

/** Plus long à lire qu'une paire : multiplicateur de réaction par déclencheur. */
const TRIGGER_EFFORT: Record<TriggerKind, number> = {
  paire: 1,
  quatreMemes: 0.95,
  sandwich: 1.12,
  mariage: 1.15,
  suite: 1.25,
  topBottom: 1.3,
};

/** Chance de repérer un déclencheur, par niveau. */
export const BOT_SPOT: Record<BotLevel, Record<TriggerKind, number>> = {
  sale: { paire: 0.98, quatreMemes: 1, sandwich: 0.9, mariage: 0.85, suite: 0.75, topBottom: 0.5 },
  correct: { paire: 0.94, quatreMemes: 0.97, sandwich: 0.78, mariage: 0.7, suite: 0.58, topBottom: 0.35 },
  debonnaire: { paire: 0.85, quatreMemes: 0.9, sandwich: 0.6, mariage: 0.5, suite: 0.38, topBottom: 0.2 },
};

/** Chance d'un faux tap, par robot et par carte posée sans déclencheur. */
export const BOT_FALSE_TAP: Record<BotLevel, number> = {
  debonnaire: 0.006,
  correct: 0.004,
  sale: 0.0025,
};

/** Un tas « qui ressemble » (presque une suite, presque une paire) : tentation ×4. */
export const BOT_TEMPTATION = 4;

/** Rythme de pose : médiane par niveau, bornes communes. */
export const BOT_POSE_MEDIAN_MS: Record<BotLevel, number> = {
  sale: 600,
  correct: 700,
  debonnaire: 850,
};
export const BOT_POSE_MIN_MS = Math.max(450, TEMPO_MIN_MS + 50);
export const BOT_POSE_MAX_MS = 1500;
/** Une claque perdue coupe un peu le rythme. */
export const BOT_POSE_AFTER_LOSS_MS = 250;

/** Nom de la variable d'environnement qui règle le délai de réflexion. */
export const BOT_DELAY_ENV = 'BATAILLOTOM_BOT_DELAY_MS';

/** Délai forcé par l'environnement (tests, démonstrations), ou null. */
function forcedDelay(): number | null {
  const override = Number(process.env[BOT_DELAY_ENV]);
  return Number.isFinite(override) && override >= 0 ? override : null;
}

/** Tirage log-normal de médiane `median`. */
function lognormal(random: () => number, median: number, sigma: number): number {
  const u = Math.max(1e-9, random());
  const v = random();
  const normal = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return median * Math.exp(sigma * normal);
}

/**
 * Réaction pure d'un robot : de la carte lisible au doigt.
 *
 * `BATAILLOTOM_BOT_DELAY_MS` remplace la valeur du niveau — `0` pour des tests
 * déterministes, ou une démonstration ralentie.
 */
export function botReactionMs(
  level: BotLevel,
  random: () => number = Math.random,
  trigger: TriggerKind = 'paire',
): number {
  const forced = forcedDelay();
  if (forced !== null) return forced;
  const median = BOT_REACTION_MS[level] * TRIGGER_EFFORT[trigger];
  return Math.round(Math.min(median * 2.5, Math.max(TAP_MIN_REACTION_MS + 60, lognormal(random, median, REACTION_SIGMA))));
}

/** Trajet simulé d'un robot : aller, affichage de la carte, retour. */
export interface BotPath {
  readonly downMs: number;
  readonly displayMs: number;
  readonly upMs: number;
}

/**
 * Réseau et affichage simulés, variés et crédibles : aller de 8 à 150 ms
 * (médiane 30), affichage = vol de la carte + une image, retour proche de
 * l'aller.
 */
export function botPath(random: () => number = Math.random): BotPath {
  if (forcedDelay() !== null) return { downMs: 0, displayMs: 0, upMs: 0 };
  const downMs = Math.round(Math.min(150, Math.max(8, lognormal(random, 30, 0.5))));
  const upMs = Math.round(downMs * (0.8 + 0.4 * random()));
  const displayMs = Math.round(POSE_MS + 17 * random());
  return { downMs, displayMs, upMs };
}

/** Le robot repère-t-il ce déclencheur ? */
export function botSpots(level: BotLevel, trigger: TriggerKind, random: () => number = Math.random): boolean {
  if (forcedDelay() !== null) return trigger === 'paire' || random() < BOT_SPOT[level][trigger];
  return random() < BOT_SPOT[level][trigger];
}

/** Le robot tape-t-il à faux sur cette carte ? */
export function botFalseTaps(level: BotLevel, tempting: boolean, random: () => number = Math.random): boolean {
  if (forcedDelay() !== null) return false;
  return random() < BOT_FALSE_TAP[level] * (tempting ? BOT_TEMPTATION : 1);
}

/**
 * Délai avant qu'un robot ne pose sa carte : log-normal, borné, jamais sous
 * le tempo anti-rafale (une pose avalée laisserait la table attendre huit
 * secondes une pose d'office).
 */
export function botPoseMs(level: BotLevel, random: () => number = Math.random, afterLoss = false): number {
  const forced = forcedDelay();
  if (forced !== null) return Math.max(TEMPO_MIN_MS + 60, forced);
  const raw = lognormal(random, BOT_POSE_MEDIAN_MS[level], 0.3) + (afterLoss ? BOT_POSE_AFTER_LOSS_MS : 0);
  return Math.round(Math.min(BOT_POSE_MAX_MS, Math.max(BOT_POSE_MIN_MS, raw)));
}
