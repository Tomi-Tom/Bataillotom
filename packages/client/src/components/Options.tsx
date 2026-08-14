/**
 * Panneau des 8 variantes cochables de la bataille corse.
 *
 * Les options ne sont fixées qu'à la création de la room (via `room:join`
 * avec un roomCode vide — le serveur sanitize via `sanitizeOptions`). Il n'y a
 * pas d'event `room:options` ultérieur, donc le panneau est éditable sur
 * l'écran de création (Home) et en lecture seule dans le lobby.
 */

import { DEFAULT_OPTIONS, OPTION_IDS, type RoomOptions } from '@bataillotom/engine';

/** Libellés humains des 8 variantes. */
const OPTION_LABELS: Record<keyof RoomOptions, string> = {
  figuresPaient: 'Pénalité figure',
  sandwich: 'Sandwich',
  suite: 'Suite',
  mariage: 'Mariage (R+D)',
  topBottom: 'Top-Bottom',
  quatreMemes: 'Quatre mêmes',
  slapIn: 'Slap-in (éliminé revient)',
  deuxJeux: 'Deux jeux (64 cartes)',
};

/** Aide courte pour chaque variante. */
const OPTION_HINTS: Record<keyof RoomOptions, string> = {
  figuresPaient: 'As=4, R=3, D=2, V=1 — le suivant doit répondre.',
  sandwich: 'X-Y-X (3 cartes) déclenche le tap.',
  suite: '3 valeurs consécutives déclenchent le tap.',
  mariage: 'Roi + Dame consécutifs déclenchent.',
  topBottom: 'Dessus = dessous du tas déclenche.',
  quatreMemes: '4 cartes de même valeur d’affilée.',
  slapIn: 'Un éliminé peut revenir en tapant un tas.',
  deuxJeux: '64 cartes au lieu de 32 (parties plus longues).',
};

interface OptionsProps {
  options: RoomOptions;
  onChange?: (options: RoomOptions) => void;
  disabled?: boolean;
}

export function Options({ options, onChange, disabled = false }: OptionsProps) {
  return (
    <div className="options">
      <h2 className="options__title">Variantes</h2>
      <div className="options__grid">
        {OPTION_IDS.map((id) => (
          <OptionToggle
            key={id}
            id={id}
            checked={options[id]}
            disabled={disabled}
            onChange={(value) => onChange?.({ ...options, [id]: value })}
          />
        ))}
      </div>
    </div>
  );
}

function OptionToggle({
  id,
  checked,
  disabled,
  onChange,
}: {
  id: keyof RoomOptions;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label
      className={`option${checked ? ' option--on' : ''}${disabled ? ' option--disabled' : ''}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="option__checkbox"
      />
      <span className="option__body">
        <span className="option__label">{OPTION_LABELS[id]}</span>
        <span className="option__hint">{OPTION_HINTS[id]}</span>
      </span>
    </label>
  );
}

export { DEFAULT_OPTIONS };
