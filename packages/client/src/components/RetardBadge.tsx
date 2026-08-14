/**
 * Le badge de retard — ressenti instantané du tap.
 *
 * Affiché dès le ack `game:slap` (qui porte `{ won, retard }`), avant le
 * `game:event` suivant. Vert « GAGNÉ ! » si le tappeur a gagné le tas, rouge
 * « +X ms » s'il est arrivé en retard. S'efface après 2 s (géré par le store).
 *
 * C'est la signature de Bataillotom : on ressort la latence du réflexe au
 * lieu de la cacher — le retardataire voit son retard affiché en chiffres.
 */

import { useStore, type SlapFeedback } from '../lib/store.js';

export function RetardBadge() {
  const feedback = useStore((s) => s.slapFeedback);

  if (feedback === null) return null;

  return <RetardBadgeCard feedback={feedback} />;
}

function RetardBadgeCard({ feedback }: { feedback: SlapFeedback }) {
  const won = feedback.won;
  const retard = feedback.retard;

  return (
    <div
      key={feedback.at}
      className={`retard-badge retard-badge--${won ? 'won' : 'late'}`}
      role="status"
    >
      {won ? (
        <span className="retard-badge__text">GAGNÉ !</span>
      ) : (
        <span className="retard-badge__text tnum">+{retard} ms</span>
      )}
    </div>
  );
}
