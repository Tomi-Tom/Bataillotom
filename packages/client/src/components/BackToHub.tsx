/**
 * Le chemin du retour vers le hub des mini-jeux.
 *
 * Un jeu qui ne se quitte pas est un cul-de-sac. Il est présent à l'accueil,
 * dans le salon et sur l'écran de fin — jamais pendant la partie, pour ne pas
 * concurrencer les actions au moment où l'œil doit rester sur le tas.
 */

const HUB_URL = 'https://arcade.tombp.fr';

export function BackToHub({ className = '' }: { className?: string }) {
  return (
    <a href={HUB_URL} className={`hub ${className}`} title="Retour au hub des mini-jeux">
      <span aria-hidden="true" className="hub__dot" />
      Arcade
    </a>
  );
}
