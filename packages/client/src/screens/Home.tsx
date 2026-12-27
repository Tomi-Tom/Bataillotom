/**
 * L'accueil : un pseudo, puis créer une table ou en rejoindre une.
 *
 * Deux corrections de confiance ici, petites en lignes et grandes en effet :
 *
 *  - le titre. Il affichait « Batailletom » — `Bataille<span>tom</span>` — sur
 *    la toute première chose que lit un joueur, alors que le `<title>`, le
 *    README et le domaine de production disent Bataillotom ;
 *  - les refus. Rejoindre un code inexistant ne produisait strictement rien à
 *    l'écran : le conteneur de messages n'existait que dans la table. Le
 *    joueur cliquait, et il ne se passait rien.
 */

import { useEffect, useState, type FormEvent } from 'react';

import { DEFAULT_OPTIONS, type RoomOptions } from '@bataillotom/engine';
import { LienArcade, fiche } from '@tombp/arcade';

import { Options } from '../components/Options.js';
import { CardFace } from '../components/CardFace.js';
import { Signature } from '../components/Signature.js';
import { AccueilPoche } from '../components/poche/AccueilPoche.js';
import { PanneauLed } from '../vestiaire/objets.js';
import { createTable, joinTable } from '../lib/actions.js';
import { MAX_NAME_LENGTH, loadName } from '../lib/identity.js';
import { CODE_LENGTH, goLocal } from '../lib/router.js';
import { useStore } from '../lib/store.js';
import { useTelephone } from '../lib/telephone.js';

/** Le jeu, tel que le catalogue de la collection le décrit. Le pitch vient de là et de nulle part ailleurs. */
const FICHE = fiche('TBP-005');

/**
 * L'état de l'accueil, le même pour toutes ses mises en page : au bureau la
 * feuille de match entière, au téléphone l'essentiel sous le pouce.
 */
export function useAccueil(initialCode: string) {
  const connected = useStore((state) => state.connected);
  const joinError = useStore((state) => state.joinError);
  const setJoinError = useStore((state) => state.setJoinError);

  const [name, setName] = useState(() => loadName());
  const [code, setCode] = useState(initialCode);
  const [mode, setMode] = useState<'create' | 'join'>(initialCode === '' ? 'create' : 'join');
  const [options, setOptions] = useState<RoomOptions>(DEFAULT_OPTIONS);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialCode === '') return;
    setCode(initialCode);
    setMode('join');
  }, [initialCode]);

  const trimmedName = name.trim();
  const trimmedCode = code.trim().toUpperCase();
  const missing =
    !connected
      ? 'Connexion au serveur…'
      : trimmedName.length === 0
        ? 'Choisissez un pseudo.'
        : mode === 'join' && trimmedCode.length < CODE_LENGTH
          ? `Le code fait ${String(CODE_LENGTH)} lettres.`
          : null;

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (missing !== null || busy) return;
    setBusy(true);
    setJoinError(null);
    if (mode === 'create') await createTable(trimmedName, options);
    else await joinTable(trimmedCode, trimmedName);
    setBusy(false);
  };

  return {
    connected, joinError, name, setName, code, setCode, mode, setMode, options, setOptions, busy, missing, submit,
    trimmedName, trimmedCode,
  };
}

export type Accueil = ReturnType<typeof useAccueil>;

export function Home({ initialCode = '' }: { initialCode?: string }) {
  const accueil = useAccueil(initialCode);
  const telephone = useTelephone();
  if (telephone) return <AccueilPoche accueil={accueil} invite={initialCode !== ''} />;
  return <AccueilBureau accueil={accueil} />;
}

function AccueilBureau({ accueil }: { accueil: Accueil }) {
  const { joinError, name, setName, code, setCode, mode, setMode, options, setOptions, busy, missing, submit } = accueil;

  return (
    <div className="zinc home">
      {/* Le mur du vestiaire : neuf casiers vert d'eau, le banc, et le
          panneau LED du quatrième arbitre accroché de travers. Décor muet. */}
      <div className="casiers" aria-hidden="true">
        {Array.from({ length: 9 }, (_, k) => (
          <span key={k} className="casier">
            <span className="casier__num">{k + 1}</span>
            <span className="casier__fentes" />
            {k === 6 && <span className="casier__maillot" />}
          </span>
        ))}
      </div>
      <div className="banc" aria-hidden="true" />
      <div className="home__led" aria-hidden="true">
        <PanneauLed mot="BATAILLOTOM" ton="ambre" />
      </div>

      {/* L'ardoise de démonstration : ce qu'on cherche, en une image. */}
      <div className="ardoise" aria-hidden="true">
        <span className="ardoise__tas">
          <span className="ardoise__carte ardoise__carte--a">
            <CardFace card="9C" />
          </span>
          <span className="ardoise__carte ardoise__carte--b">
            <CardFace card="9D" />
          </span>
        </span>
        <span className="ardoise__mot">Sur une paire : tapez !</span>
      </div>

      {/* La feuille de match, sur sa planchette. C'est elle qu'on emporte
          ensuite sur le tableau du coach, au salon. */}
      <main className="planchette feuille home__panel">
        <span className="planchette__pince" aria-hidden="true" />
        <div className="home__bar">
          <LienArcade id={FICHE.id} />
        </div>

        <h1 className="home__title">
          <span className="sr-only">Bataillotom — </span>Feuille de match
        </h1>
        <p className="home__club">A.S. Cyrnos · Bataillotom, la bataille corse</p>
        <p className="home__lead">{FICHE.blurb}</p>

        <form onSubmit={(event) => void submit(event)} className="home__form">
          <div className="feuille__ligne">
            <span className="feuille__entete">Capitaine</span>
            <label className="field feuille__champ">
              <span className="sr-only">Votre pseudo</span>
              <span className="brassard" aria-hidden="true">C</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value.slice(0, MAX_NAME_LENGTH))}
                placeholder="Tom"
                autoComplete="nickname"
                className="field__input field__input--feutre"
                maxLength={MAX_NAME_LENGTH}
              />
            </label>
          </div>
          <div className="feuille__ligne">
            <span className="feuille__entete">Effectif</span>
            <span className="feuille__valeur">de 2 à 8 joueurs</span>
          </div>
          <div className="feuille__ligne">
            <span className="feuille__entete">Consigne</span>
            <span className="feuille__valeur feuille__feutre">Une paire ? On tape. Le plus rapide ramasse tout.</span>
          </div>

          <div className="tabs" role="tablist" aria-label="Créer ou rejoindre">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'create'}
              onClick={() => setMode('create')}
              className={`tab${mode === 'create' ? ' tab--on' : ''}`}
            >
              Créer une table
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'join'}
              onClick={() => setMode('join')}
              className={`tab${mode === 'join' ? ' tab--on' : ''}`}
            >
              Rejoindre
            </button>
          </div>

          {mode === 'join' ? (
            <label className="field">
              <span className="field__label">Code de la table</span>
              <input
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.toUpperCase().slice(0, CODE_LENGTH))
                }
                placeholder="ABCD"
                autoFocus
                className="field__input field__input--code tnum"
                inputMode="text"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </label>
          ) : (
            <Options options={options} onChange={setOptions} />
          )}

          <button type="submit" disabled={missing !== null || busy} className="button button--primary">
            {busy ? 'Un instant…' : mode === 'create' ? 'Créer la table' : 'Rejoindre la table'}
          </button>

          {/* Un bouton désactivé qui explique pourquoi. */}
          {missing !== null && <p className="home__missing">{missing}</p>}

          {joinError !== null && (
            <p className="home__error" role="alert">
              {joinError}
              {joinError.includes('commencée') && (
                <span className="home__error-hint">
                  {' '}
                  Une partie en cours ne s’ouvre qu’à ses joueurs : rouvrez le lien
                  de la table depuis le même navigateur, votre place vous y attend
                  une minute.
                </span>
              )}
            </p>
          )}
        </form>
        {/* Sur un écran tactile seulement : une tablette se pose aussi au milieu. */}
        <button type="button" className="home__local" onClick={goLocal}>
          Un seul écran pour tous, posé à plat
        </button>
        <Signature />
      </main>
    </div>
  );
}
