import { useState } from 'react';

import { OPTION_IDS, type RoomOptions } from '@bataillotom/engine';

import { seatOf } from '../anim/tokens.js';
import { GrilleOptions } from '../components/Options.js';
import { FeuillePoche } from '../components/poche/FeuillePoche.js';
import { MAX_NAME_LENGTH, loadName } from '../lib/identity.js';
import { Maillot } from '../vestiaire/objets.js';
import {
  MAX_LOCAL,
  MIN_LOCAL,
  lirePrenoms,
  nouvellePartie,
  partieEnCours,
  sauverPartie,
  sauverPrenoms,
} from './partie.js';

/** Une graine neuve, tirée par l'appareil. */
function graine(): number {
  return typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
    ? crypto.getRandomValues(new Uint32Array(1))[0]!
    : Math.floor(Math.random() * 2 ** 32);
}

/**
 * Qui joue autour du téléphone : deux, trois ou quatre maillots, un prénom
 * chacun — ou pas, « Joueur 2 » joue très bien. Aucun serveur n'est nécessaire.
 */
export function ReglagesLocaux({
  options,
  setOptions,
  onJouer,
}: {
  options: RoomOptions;
  setOptions: (options: RoomOptions) => void;
  /** La partie est écrite sur le téléphone : il n'y a plus qu'à ouvrir le terrain. */
  onJouer: () => void;
}) {
  const [prenoms, setPrenoms] = useState(() => lirePrenoms(loadName()));
  const [enCours] = useState(partieEnCours);
  const [regles, setRegles] = useState(false);

  const nombre = (n: number): void =>
    setPrenoms((avant) => Array.from({ length: n }, (_, i) => avant[i] ?? ''));

  const commencer = (event: React.FormEvent): void => {
    event.preventDefault();
    sauverPrenoms(prenoms);
    sauverPartie(nouvellePartie(prenoms, options, graine()));
    onJouer();
  };

  return (
    <form className="reglages-locaux" onSubmit={commencer}>
      <div className="reglages-locaux__nombre" role="group" aria-label="Nombre de joueurs">
        {Array.from({ length: MAX_LOCAL - MIN_LOCAL + 1 }, (_, i) => i + MIN_LOCAL).map((n) => (
          <button key={n} type="button" aria-pressed={prenoms.length === n} onClick={() => nombre(n)}>
            {n} joueurs
          </button>
        ))}
      </div>
      <ul className="reglages-locaux__noms">
        {prenoms.map((prenom, i) => (
          <li key={i}>
            <label>
              <Maillot identity={seatOf(i)} initiale={([...prenom.trim()][0] ?? String(i + 1)).toLocaleUpperCase('fr')} />
              <input
                aria-label={`Prénom du joueur ${String(i + 1)}`}
                value={prenom}
                placeholder={`Joueur ${String(i + 1)}`}
                maxLength={MAX_NAME_LENGTH}
                autoComplete="off"
                autoCorrect="off"
                enterKeyHint={i === prenoms.length - 1 ? 'done' : 'next'}
                onChange={(event) =>
                  setPrenoms((avant) => avant.map((p, j) => (j === i ? event.target.value.slice(0, MAX_NAME_LENGTH) : p)))
                }
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  const champs = event.currentTarget.form?.querySelectorAll('input');
                  const suivant = champs?.[i + 1];
                  if (suivant !== undefined) suivant.focus();
                  else event.currentTarget.blur();
                }}
              />
            </label>
          </li>
        ))}
      </ul>
      {enCours !== null && (
        <button type="button" className="bouton-poche" onClick={onJouer}>
          Reprendre la partie
        </button>
      )}
      {enCours === null && (
        <button type="submit" className="bouton-poche">
          Jouer
        </button>
      )}
      <div className="reglages-locaux__suite">
        {enCours !== null && (
          <button type="submit" className="lien-poche">
            Nouvelle partie
          </button>
        )}
        <button type="button" className="lien-poche" onClick={() => setRegles(true)}>
          Variantes · {OPTION_IDS.filter((id) => options[id]).length}
        </button>
      </div>
      <FeuillePoche ouverte={regles} titre="Règlement" onFermer={() => setRegles(false)}>
        <GrilleOptions options={options} onChange={setOptions} />
        <button type="button" className="bouton-poche feuille-poche__ok" onClick={() => setRegles(false)}>
          C’est noté
        </button>
      </FeuillePoche>
    </form>
  );
}
