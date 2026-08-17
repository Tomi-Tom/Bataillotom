/**
 * La signature de l'auteur, au pied de l'accueil.
 *
 * Elle ne paraît que sur cet écran, et c'est la seule décision qui compte ici :
 * ce jeu se gagne en tapant l'écran au bon moment, et un lien externe posé sur
 * le trajet du pouce finirait par s'ouvrir en pleine manche. Sous le panneau de
 * l'accueil, elle est loin du tas comme du pouce, et elle disparaît dès que la
 * table est ouverte.
 *
 * Le domaine nu ne répond pas : seul `www` est servi. Ces quatre lettres sont
 * la différence entre une signature et un lien mort.
 */

const AUTHOR_URL = 'https://www.tombp.fr';

export function Signature({ className = '' }: { className?: string }) {
  return (
    <p className={`sign ${className}`}>
      fait par{' '}
      {/* Nouvel onglet : le salon derrière garde son siège et sa connexion. */}
      <a className="sign__name" href={AUTHOR_URL} target="_blank" rel="noreferrer">
        Tomi-Tom
      </a>
    </p>
  );
}
