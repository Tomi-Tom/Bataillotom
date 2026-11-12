/**
 * L'heure du serveur, vue d'ici.
 *
 * Un seul fournisseur, branché par `socket.ts` au démarrage : le canal natif
 * (`channel.serverNow()`, battement de cœur `clock:sync`) ou, sous Socket.IO,
 * la même synchronisation faite à la main. Tant que rien n'est mesuré — un
 * ancien serveur ne répond pas à `clock:sync` —, on retombe sur le décalage
 * déduit du `serverNow` des messages d'état, puis sur l'horloge locale.
 *
 * Isolé de `socket.ts` exprès : le magasin et les tests purs en ont besoin
 * sans ouvrir de connexion.
 */

export interface ClockEstimate {
  /** `heure serveur − heure locale`, en millisecondes. */
  readonly offsetMs: number;
  /** Aller-retour de l'échantillon retenu. */
  readonly rttMs: number;
}

let measured: () => ClockEstimate | null = () => null;
/** Repli : décalage lu dans les messages d'état (sans correction de trajet). */
let fallbackOffset: number | null = null;

/** Branche la mesure du transport. */
export function setClockSource(source: () => ClockEstimate | null): void {
  measured = source;
}

/** Note le `serverNow` d'un message d'état, corrigé de la moitié du trajet. */
export function noteServerNow(serverNow: number, rttMs: number | null): void {
  const observed = serverNow + (rttMs ?? 0) / 2 - Date.now();
  // On ne recale que si l'écart devient visible : un décompte qui sautille
  // d'une demi-seconde est pire qu'un décompte un peu faux.
  if (fallbackOffset === null || Math.abs(observed - fallbackOffset) > 250) fallbackOffset = observed;
}

/** Le décalage retenu, mesuré de préférence. `null` : rien de connu. */
export function clockOffset(): number | null {
  return measured()?.offsetMs ?? fallbackOffset;
}

/** L'heure du serveur, estimée. */
export function serverNow(): number {
  return Date.now() + (clockOffset() ?? 0);
}

/**
 * Une échéance du serveur ramenée dans l'horloge locale.
 *
 * Avec un décalage mesuré : `at − décalage`. Sans : la durée restante telle
 * que le serveur la voyait à l'émission (`at − serverNow`), moins la moitié
 * du trajet, posée sur maintenant. C'est ce qui rend un décompte juste après
 * un rechargement : il ne repart plus plein (audit des règles, n° 9).
 */
export function localDeadline(at: number, sentServerNow: number, rttMs: number | null): number {
  const measuredOffset = measured()?.offsetMs;
  if (measuredOffset !== undefined) return at - measuredOffset;
  return Date.now() + (at - sentServerNow) - (rttMs ?? 0) / 2;
}
