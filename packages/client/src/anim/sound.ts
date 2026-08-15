/**
 * Trois sons, synthétisés. Aucun asset, aucune musique.
 *
 * L'oreille réagit quarante à soixante millisecondes plus vite que l'œil. Dans
 * un jeu où tout se joue en dizaines de millisecondes, le bruit du tas qui
 * prend une carte n'est pas une décoration : c'est une aide au réflexe, donc
 * du gameplay. Et le clic des cartes crée le rythme, donc le suspense entre
 * deux poses.
 *
 * Tous sont déclenchés **localement**, jamais attendus du réseau : le son du
 * geste part avec le geste, pas avec sa confirmation.
 *
 * Volontairement absents : la musique de fond, et tout son de plus de 200 ms.
 */

export type SoundName = 'place' | 'tap' | 'win' | 'burn';

let context: AudioContext | null = null;
let enabled = false;

/** Le contexte n'existe qu'après un geste de l'utilisateur. */
function audio(): AudioContext | null {
  if (!enabled) return null;
  if (context !== null) return context;
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext;
  if (typeof Ctor !== 'function') return null;
  try {
    context = new Ctor();
    return context;
  } catch {
    return null;
  }
}

/**
 * Allume ou éteint le son.
 *
 * À appeler depuis un gestionnaire d'évènement : la plupart des navigateurs
 * refusent de créer un contexte audio sans geste préalable, et un bouton
 * « son » qui ne produit rien au premier clic est pire qu'un bouton éteint.
 */
export function setSoundEnabled(value: boolean): void {
  enabled = value;
  if (!value) return;
  const ctx = audio();
  if (ctx !== null && ctx.state === 'suspended') void ctx.resume();
}

export function isSoundEnabled(): boolean {
  return enabled;
}

/** Une enveloppe courte : attaque immédiate, extinction exponentielle. */
function blip(
  ctx: AudioContext,
  type: OscillatorType,
  from: number,
  to: number,
  ms: number,
  gain: number,
): void {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), now + ms / 1000);
  amp.gain.setValueAtTime(gain, now);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + ms / 1000);
  osc.connect(amp).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + ms / 1000 + 0.02);
}

/**
 * Les quatre sons du jeu.
 *
 * - `place` : clic sec de la carte qui touche le tas, sous 25 ms. C'est lui
 *   qui donne le tempo de la partie.
 * - `tap` : le geste part. Bref, aigu, sans jugement — il ne dit pas si c'est
 *   gagné.
 * - `win` : le « clac » du tas qu'on rafle. Plus grave et plus fort.
 * - `burn` : mat, étouffé, descendant. Le son d'une carte qu'on perd.
 */
export function play(name: SoundName): void {
  const ctx = audio();
  if (ctx === null) return;
  if (ctx.state === 'suspended') void ctx.resume();
  switch (name) {
    case 'place':
      blip(ctx, 'square', 1750, 900, 22, 0.045);
      break;
    case 'tap':
      blip(ctx, 'triangle', 2100, 1500, 30, 0.06);
      break;
    case 'win':
      blip(ctx, 'square', 620, 190, 110, 0.13);
      break;
    case 'burn':
      blip(ctx, 'sine', 220, 55, 180, 0.11);
      break;
  }
}
