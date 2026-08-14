/**
 * Accueil : créer une room ou en rejoindre une par code.
 *
 * La création fixe les 8 variantes (le panneau Options est éditable ici).
 * Le rejoindre n'envoie pas d'options — le serveur assainit celles de l'hôte.
 */

import { useState, type FormEvent } from 'react';

import { DEFAULT_OPTIONS, type RoomOptions } from '@bataillotom/engine';

import { BackToHub } from '../components/BackToHub.js';
import { Options } from '../components/Options.js';
import { useStore } from '../lib/store.js';

export function Home() {
  const createRoom = useStore((s) => s.createRoom);
  const joinRoom = useStore((s) => s.joinRoom);
  const connected = useStore((s) => s.connected);

  const [code, setCode] = useState('');
  const [options, setOptions] = useState<RoomOptions>(DEFAULT_OPTIONS);
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [busy, setBusy] = useState(false);

  const trimmed = code.trim().toUpperCase();
  const canSubmit =
    connected &&
    !busy &&
    (mode === 'create' || trimmed.length >= 1);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    if (mode === 'create') await createRoom(options);
    else await joinRoom(trimmed);
    setBusy(false);
  };

  return (
    <div className="table-felt relative grid min-h-full place-items-center overflow-hidden p-5">
      <main className="panel relative z-10 w-[min(27rem,100%)] rounded-3xl p-7">
        <BackToHub className="absolute right-5 top-5" />

        <div className="home__brand" aria-hidden="true">
          <span className="home__brand-icon">🃏</span>
        </div>

        <h1 className="home__title">
          Bataille<span className="home__title-accent">tom</span>
        </h1>
        <p className="home__subtitle">
          La bataille corse en ligne, 2 à 8 joueurs. Le premier qui tape gagne le tas.
        </p>

        {!connected && (
          <p className="home__warning">Connexion au serveur…</p>
        )}

        <form onSubmit={submit} className="home__form">
          <div className="tab-group">
            <TabButton active={mode === 'create'} onClick={() => setMode('create')}>
              Créer une room
            </TabButton>
            <TabButton active={mode === 'join'} onClick={() => setMode('join')}>
              Rejoindre
            </TabButton>
          </div>

          {mode === 'join' ? (
            <Field label="Code de la room">
              <input
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.toUpperCase().slice(0, 4))
                }
                placeholder="ABCD"
                autoFocus
                className="code-input tnum"
              />
            </Field>
          ) : (
            <Options options={options} onChange={setOptions} />
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="primary-button"
          >
            {mode === 'create' ? 'Créer la room' : 'Rejoindre la room'}
          </button>
        </form>

        <p className="home__hint">
          La bataille corse : on retourne les cartes à tour de rôle. Dès qu’une
          paire, un sandwich ou une suite apparaît sur le tas, le premier qui
          tape ramasse. Une figure lancée un défi — le suivant doit répondre.
        </p>
      </main>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`tab${active ? ' tab--active' : ''}`}
    >
      {children}
    </button>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span className="field__label">{label.toUpperCase()}</span>
      {children}
    </label>
  );
}
