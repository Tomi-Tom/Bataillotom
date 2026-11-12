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

import { bus, contexte, deverrouiller } from '@tombp/arcade';

export type SoundName = 'place' | 'tap' | 'win' | 'burn';

let enabled = false;

/**
 * Le contexte audio : celui du cadre commun, et aucun autre.
 *
 * Le jeu ouvrait le sien au montage de la table, sans geste (« The
 * AudioContext was not allowed to start », deux fois par onglet), en plus de
 * celui d'`@tombp/arcade` : deux contextes pour un seul jeu (audit table,
 * § 9). Il n'y en a plus qu'un, créé au premier geste du joueur — par le
 * bouton du son du paquet, qui écoute le premier `pointerdown`, ou par le
 * geste de jeu lui-même (`geste: true`). Un son déclenché sans geste (la pose
 * d'un adversaire) ne crée jamais rien : sans contexte, il se tait.
 */
function audio(geste: boolean): AudioContext | null {
  if (!enabled) return null;
  return geste ? deverrouiller() : contexte();
}

/**
 * Suit le réglage de la collection (`volume > 0`). N'ouvre aucun contexte :
 * ce n'est pas un geste du joueur.
 */
export function setSoundEnabled(value: boolean): void {
  enabled = value;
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
  // Sur le bus du cadre commun : le volume réglé au bouton s'applique aussi.
  osc.connect(amp).connect(bus() ?? ctx.destination);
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
export function play(name: SoundName, { geste = false }: { geste?: boolean } = {}): void {
  const ctx = audio(geste);
  if (ctx === null) return;
  // Sans geste, un contexte endormi le reste : le reprendre ici serait refusé.
  if (ctx.state === 'suspended' && !geste) return;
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
