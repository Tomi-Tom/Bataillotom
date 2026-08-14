/**
 * Constantes temporelles et horloge du serveur.
 *
 * Le moteur est pur et sans horloge : tout le timing est de la responsabilité
 * du serveur (arbitre temporel). Ces constantes bornent les fenêtres :
 *
 * - {@link TURN_TIMEOUT_MS} : pose auto si le joueur courant ne pose pas.
 * - {@link TEMPO_MIN_MS} : anti-spam pose (deux poses trop rapprochées ignorées).
 * - {@link TAP_WINDOW_MS} : fenêtre de tap ouverte après un déclencheur.
 * - {@link DEFI_TIMEOUT_MS} : timeout d'un défi (le challenger ramasse).
 *
 * `now()` est l'horloge du serveur. En pratique c'est `Date.now()` ; les tests
 * peuvent remplacer l'horloge d'une room via `Room.now` (injectable).
 */
export const TURN_TIMEOUT_MS = 8000;
export const TEMPO_MIN_MS = 400;
export const TAP_WINDOW_MS = 1500;
export const DEFI_TIMEOUT_MS = 8000;

/** Horloge serveur — wrapper isolé pour pouvoir le mocker dans les tests. */
export function now(): number {
  return Date.now();
}
