/**
 * Les huit variantes de la bataille corse.
 *
 * Chaque phrase énonce l'**effet** de la variante, jamais son intérêt : on dit
 * ce qui change dans la partie, pas ce qu'un joueur devrait préférer. Un
 * invité doit savoir à quoi il joue avant que ça commence ; découvrir une
 * variante au premier coup surprenant, c'est se croire volé.
 *
 * Les options ne sont fixées qu'à la création : le protocole n'a pas
 * d'évènement de mise à jour. Le panneau est donc éditable sur l'accueil et en
 * lecture seule dans le salon, ce que dit le `fieldset` désactivé.
 */

import { DEFAULT_OPTIONS, OPTION_IDS, inertOptions, type RoomOptions } from '@bataillotom/engine';

/** Pourquoi une variante cochée ne change rien, avec les réglages en cours. */
const INERT_WHY: Partial<Record<keyof RoomOptions, string>> = {
  mariage: 'Sans effet ici : quand les figures paient, le Roi lance un défi et la claque y est interdite.',
  quatreMemes: 'Sans effet : la paire part toujours avant le quatrième.',
};

const OPTION_LABELS: Record<keyof RoomOptions, string> = {
  figuresPaient: 'Les figures paient',
  sandwich: 'Sandwich',
  suite: 'Suite',
  mariage: 'Mariage',
  topBottom: 'Dessus-dessous',
  quatreMemes: 'Quatre mêmes',
  slapIn: 'Retour en tapant',
  deuxJeux: 'Deux jeux',
  claqueEnDefi: 'Claque en défi',
  suivantApresFenetre: 'Le suivant reprend',
};

const OPTION_HINTS: Record<keyof RoomOptions, string> = {
  figuresPaient:
    'Une figure posée lance un défi : le suivant a 4 essais pour un As, 3 pour un Roi, 2 pour une Dame, 1 pour un Valet. Sans « Claque en défi », taper pendant un défi coûte une carte.',
  sandwich: 'Deux cartes de même valeur séparées par une troisième déclenchent le tap.',
  suite: 'Trois valeurs qui se suivent, montantes ou descendantes, déclenchent le tap.',
  mariage: 'Un Roi et une Dame posés coup sur coup déclenchent le tap.',
  topBottom: 'La carte du dessus égale celle du dessous du tas : le tas entier se joue.',
  quatreMemes: 'Quatre cartes de même valeur d’affilée déclenchent le tap.',
  slapIn: 'Un joueur sans carte reste à table et revient en gagnant un tas, tant qu’au moins deux joueurs ont encore des cartes.',
  deuxJeux: '64 cartes au lieu de 32. Les parties durent environ trois fois plus longtemps.',
  claqueEnDefi:
    'Pendant un défi, une paire ou un autre déclencheur se tape aussi : la claque gagne le tas et annule le défi. Si personne ne tape, le défi reprend.',
  suivantApresFenetre:
    'Quand personne ne tape à temps, c’est le joueur suivant qui pose. Sinon, celui qui a révélé le déclencheur rejoue d’office.',
};

interface OptionsProps {
  options: RoomOptions;
  onChange?: (options: RoomOptions) => void;
  disabled?: boolean;
}

/**
 * Le panneau, replié.
 *
 * Les huit variantes et leurs huit phrases d'explication déroulaient 600 px
 * sous le champ du pseudo : sur un écran de 844, le bouton « Créer la table »
 * tombait à 1066 px, c'est-à-dire hors de vue (P1-6). Elles sont à un geste,
 * et le résumé dit combien sont actives pour que le repli ne cache rien.
 */
export function Options({ options, onChange, disabled = false }: OptionsProps) {
  const active = OPTION_IDS.filter((id) => options[id]).length;
  return (
    <details className="options-disclosure">
      <summary className="options-disclosure__summary">
        Variantes ({active} active{active > 1 ? 's' : ''})
      </summary>
      <GrilleOptions options={options} onChange={onChange} disabled={disabled} />
    </details>
  );
}

/** Les cases à cocher seules, sans le repli : au téléphone, une feuille les porte. */
export function GrilleOptions({ options, onChange, disabled = false }: OptionsProps) {
  const inert = new Set(inertOptions(options));
  return (
    <fieldset className="options" disabled={disabled}>
      <legend className="sr-only">Variantes</legend>
      <div className="options__grid">
        {OPTION_IDS.map((id) => (
          <label
            key={id}
            className={`option${options[id] ? ' option--on' : ''}${inert.has(id) ? ' option--inert' : ''}`}
          >
            <input
              type="checkbox"
              checked={options[id]}
              onChange={(event) => onChange?.({ ...options, [id]: event.target.checked })}
              className="option__box"
            />
            <span className="option__body">
              <span className="option__label">{OPTION_LABELS[id]}</span>
              <span className="option__hint">
                {inert.has(id) ? (INERT_WHY[id] ?? OPTION_HINTS[id]) : OPTION_HINTS[id]}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Les variantes actives, en pastilles, pour le salon. */
export function OptionsSummary({ options }: { options: RoomOptions }) {
  const active = OPTION_IDS.filter((id) => options[id]);
  return (
    <p className="options-summary">
      {active.length === 0 ? (
        <span className="options-summary__none">Règles de base — la paire seule déclenche.</span>
      ) : (
        active.map((id) => (
          <span key={id} className="options-summary__chip">
            {OPTION_LABELS[id]}
          </span>
        ))
      )}
    </p>
  );
}

export { DEFAULT_OPTIONS };
