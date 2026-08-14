/**
 * Le chemin du retour vers le hub des mini-jeux.
 *
 * Un jeu qui ne se quitte pas est un cul-de-sac : une fois la partie finie, on
 * doit pouvoir repartir choisir autre chose sans passer par la barre d'adresse.
 * Volontairement discret, il ne doit jamais concurrencer les actions de jeu.
 */

const HUB_URL = 'https://arcade.tombp.fr';

export function BackToHub({ className = '' }: { className?: string }) {
  return (
    <a
      href={HUB_URL}
      className={`back-to-hub group inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold tracking-wide transition ${className}`}
      title="Retour au hub des mini-jeux"
    >
      <span aria-hidden="true" className="back-to-hub__dot" />
      Arcade
    </a>
  );
}
