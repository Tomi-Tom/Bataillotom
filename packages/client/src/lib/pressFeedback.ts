/**
 * Le retour du geste, peint sans React.
 *
 * L'onde du tap passait par le magasin (`markPress`) : un rendu de TOUTE la
 * table, d'où 65 à 93 ms entre le clic et l'onde peinte, jusqu'à 149 ms avec
 * le processeur ralenti ×4 (audit table, § 2.3). Le tas enregistre ici une
 * fonction qui anime un élément déjà présent (Web Animations) ; `slap()`
 * l'appelle juste après l'envoi du paquet. Cible : la prochaine image.
 */

let feedback: (() => void) | null = null;

/** Le tas s'enregistre au montage, et se retire au démontage. */
export function setPressFeedback(fn: (() => void) | null): void {
  feedback = fn;
}

/** Joue le retour du geste, s'il y a un tas à l'écran. */
export function pressFeedback(): void {
  feedback?.();
}
