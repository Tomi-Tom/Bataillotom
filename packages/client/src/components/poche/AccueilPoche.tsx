import { useRef, useState } from 'react';

import { OPTION_IDS } from '@bataillotom/engine';
import { LienArcade, fiche } from '@tombp/arcade';

import { MAX_NAME_LENGTH } from '../../lib/identity.js';
import { useRetour } from '../../lib/retour.js';
import { CODE_LENGTH, goLocal } from '../../lib/router.js';
import { ReglagesLocaux } from '../../local/ReglagesLocaux.js';
import { partieEnCours } from '../../local/partie.js';
import type { Accueil } from '../../screens/Home.js';
import { PanneauLed } from '../../vestiaire/objets.js';
import { GrilleOptions } from '../Options.js';
import { Essai } from './Essai.js';
import { FeuillePoche } from './FeuillePoche.js';

const FICHE = fiche('TBP-005');

/**
 * L'accueil en une main. En haut, le panneau du quatrième arbitre et une paire
 * à taper ; sous le pouce, la feuille de match : un nom, un gros bouton. Rien
 * ne défile, les variantes et la présentation sont dans une feuille.
 */
export function AccueilPoche({ accueil, invite }: { accueil: Accueil; invite: boolean }) {
  const { connected, joinError, name, setName, code, setCode, mode, setMode, options, setOptions, busy, submit } =
    accueil;
  const [regles, setRegles] = useState(false);
  // Une partie interrompue sur ce téléphone se retrouve sans la chercher.
  const [seul, setSeul] = useState(() => !invite && partieEnCours() !== null);
  const champNom = useRef<HTMLInputElement>(null);
  const champCode = useRef<HTMLInputElement>(null);
  const rejoint = mode === 'join';
  // « Retour » ramène du code à l'accueil — sauf si l'on vient d'une invitation.
  useRetour(rejoint && !invite, () => setMode('create'));

  const envoyer = (event: React.FormEvent): void => {
    // Un bouton éteint n'explique rien : celui-ci mène au champ qui manque.
    if (rejoint && accueil.trimmedCode.length < CODE_LENGTH) {
      event.preventDefault();
      champCode.current?.focus();
      return;
    }
    if (accueil.trimmedName === '') {
      event.preventDefault();
      champNom.current?.focus();
      return;
    }
    void submit(event);
  };

  const variantes = OPTION_IDS.filter((id) => options[id]).length;

  return (
    <div className="zinc home accueil-poche">
      <div className="casiers" aria-hidden="true">
        {Array.from({ length: 4 }, (_, k) => (
          <span key={k} className="casier">
            <span className="casier__fentes" />
          </span>
        ))}
      </div>
      <div className="banc" aria-hidden="true" />

      <div className="accueil-poche__barre">
        <LienArcade id={FICHE.id} />
      </div>

      <div className="accueil-poche__scene">
        <h1 className="sr-only">Bataillotom, la bataille corse</h1>
        <PanneauLed mot="BATAILLOTOM" ton="ambre" />
        <Essai />
      </div>

      <main className="planchette accueil-poche__feuille">
        {!rejoint && (
          <div className="accueil-poche__onglets" role="tablist" aria-label="Comment jouer">
            <button type="button" role="tab" aria-selected={!seul} onClick={() => setSeul(false)}>
              Chacun le sien
            </button>
            <button type="button" role="tab" aria-selected={seul} onClick={() => setSeul(true)}>
              Un seul téléphone
            </button>
          </div>
        )}
        {seul && !rejoint ? (
          <ReglagesLocaux options={options} setOptions={setOptions} onJouer={goLocal} />
        ) : (
        <form onSubmit={envoyer} className="accueil-poche__form">
          {rejoint && (
            <label className="champ-poche">
              <span>{invite ? 'On vous attend à la table' : 'Code de la table'}</span>
              <input
                ref={champCode}
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH))
                }
                placeholder="ABCD"
                autoFocus={!invite}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                className="champ-poche__code"
              />
            </label>
          )}
          <label className="champ-poche">
            <span>Votre nom</span>
            <input
              ref={champNom}
              value={name}
              onChange={(event) => setName(event.target.value.slice(0, MAX_NAME_LENGTH))}
              placeholder="Tom"
              autoComplete="nickname"
              enterKeyHint="go"
              maxLength={MAX_NAME_LENGTH}
              className="champ-poche__nom"
            />
          </label>

          {joinError !== null && (
            <p className="home__error" role="alert">
              {joinError}
              {joinError.includes('commencée') && ' Rouvrez le lien depuis le téléphone qui y jouait.'}
            </p>
          )}

          <button type="submit" disabled={busy || !connected} className="bouton-poche">
            {!connected
              ? 'Connexion au serveur…'
              : busy
                ? 'Un instant…'
                : rejoint
                  ? 'Rejoindre la table'
                  : 'Créer la table'}
          </button>

          <div className="accueil-poche__suite">
            <button type="button" className="lien-poche" onClick={() => setMode(rejoint ? 'create' : 'join')}>
              {rejoint ? 'Créer ma table' : 'J’ai un code'}
            </button>
            <button type="button" className="lien-poche" onClick={() => setRegles(true)}>
              {rejoint ? 'Le jeu' : `Variantes · ${String(variantes)}`}
            </button>
          </div>
        </form>
        )}
      </main>

      <FeuillePoche ouverte={regles} titre="Règlement" onFermer={() => setRegles(false)}>
        <p className="feuille-poche__intro">{FICHE.blurb}</p>
        {!rejoint && <GrilleOptions options={options} onChange={setOptions} />}
        <button type="button" className="bouton-poche feuille-poche__ok" onClick={() => setRegles(false)}>
          C’est noté
        </button>
      </FeuillePoche>
    </div>
  );
}
