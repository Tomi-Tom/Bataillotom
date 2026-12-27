import { useState } from 'react';

import { OPTION_IDS, type BotLevel } from '@bataillotom/engine';
import { LienArcade } from '@tombp/arcade';

import { seatOf } from '../../anim/tokens.js';
import { addBot, leaveTable, removeBot, setReady } from '../../lib/actions.js';
import { inviter } from '../../lib/inviter.js';
import { useStore } from '../../lib/store.js';
import { seatStatusLabel } from '../../lib/table.js';
import { BOT_LEVEL_LABEL, type LobbyProps } from '../../screens/Lobby.js';
import { Maillot } from '../../vestiaire/objets.js';
import { OptionsSummary } from '../Options.js';
import { initialOf } from '../SeatStrip.js';
import { FeuillePoche } from './FeuillePoche.js';

/**
 * Le salon au téléphone : le code se touche pour inviter, les huit maillots
 * sont la table. Une place libre se touche pour y mettre un robot, un robot se
 * touche pour le renvoyer. Le gros bouton du bas est le seul qui compte.
 */
export function SalonPoche({ view, seat }: LobbyProps) {
  const roomCode = useStore((state) => state.roomCode);
  const readyStates = useStore((state) => state.readyStates);
  const seats = useStore((state) => state.seats);
  const monNom = useStore((state) => state.myName);
  const [niveau, setNiveau] = useState<BotLevel>('correct');
  const [occupe, setOccupe] = useState(false);
  const [regles, setRegles] = useState(false);

  const pret = readyStates[seat] === true;
  const prets = readyStates.filter(Boolean).length;
  const places = Math.max(seats.length, 2);

  const ajouter = async (): Promise<void> => {
    if (occupe || roomCode === null) return;
    setOccupe(true);
    await addBot(niveau);
    setOccupe(false);
  };

  return (
    <div className="zinc salon-poche">
      <h1 className="sr-only">Bataillotom — le salon</h1>
      <div className="salon-poche__barre">
        <LienArcade id="TBP-005" />
        <button type="button" className="salon-poche__quitter" onClick={leaveTable}>
          Quitter
        </button>
      </div>

      <button
        type="button"
        className="led-panneau led-panneau--ambre salon-poche__code"
        disabled={roomCode === null}
        aria-label={roomCode === null ? 'Code en attente' : `Inviter à la table ${roomCode}`}
        onClick={() => {
          if (roomCode !== null) void inviter(roomCode);
        }}
      >
        <span className="led-panneau__mot tnum">{roomCode ?? '····'}</span>
        <span className="salon-poche__inviter">Touchez pour inviter</span>
      </button>

      <main className="planchette salon-poche__feuille">
        <ul className="salon-poche__places" aria-label="Composition">
          {Array.from({ length: places }, (_, index) => {
            const identity = seatOf(index);
            const info = seats[index];
            const moi = index === seat;
            const occupee = info?.occupied === true || moi;
            const robot = info?.isBot === true;
            const nom = moi ? monNom || 'Vous' : (info?.name ?? '') || (robot ? `Robot ${String(index + 1)}` : `Joueur ${String(index + 1)}`);
            const dit = info?.ready === true || readyStates[index] === true;
            const maillot = (
              <Maillot identity={identity} initiale={occupee ? initialOf(nom, identity.mark) : '+'} />
            );
            if (!occupee) {
              return (
                <li key={index}>
                  <button
                    type="button"
                    data-robot
                    className="place-poche place-poche--libre"
                    aria-label={`Place ${String(index + 1)} libre : ajouter un robot`}
                    onClick={() => void ajouter()}
                  >
                    {maillot}
                    <span className="place-poche__etat">+ robot</span>
                  </button>
                </li>
              );
            }
            const etat = seatStatusLabel(info) ?? (dit ? 'prêt ✓' : 'pas prêt');
            if (robot) {
              return (
                <li key={index}>
                  <button
                    type="button"
                    className="place-poche place-poche--pret"
                    aria-label={`${nom}, robot : le retirer`}
                    onClick={() => void removeBot(index)}
                  >
                    {maillot}
                    <span className="place-poche__nom">{nom}</span>
                    <span className="place-poche__etat">robot ✕</span>
                  </button>
                </li>
              );
            }
            return (
              <li key={index} className={`place-poche${dit ? ' place-poche--pret' : ''}`}>
                {maillot}
                <span className="place-poche__nom">{nom}</span>
                <span className="place-poche__etat">{etat}</span>
              </li>
            );
          })}
        </ul>
        <div className="salon-poche__reglages" role="group" aria-label="Niveau du prochain robot">
          {(Object.keys(BOT_LEVEL_LABEL) as BotLevel[]).map((id) => (
            <button key={id} type="button" aria-pressed={niveau === id} onClick={() => setNiveau(id)}>
              {BOT_LEVEL_LABEL[id]}
            </button>
          ))}
        </div>
      </main>

      <div className="salon-poche__bas">
        <p className="salon-poche__note" role="status">
          {!pret
            ? prets > 0
              ? 'On n’attend plus que vous.'
              : 'Coup d’envoi quand tout le monde est prêt.'
            : prets >= 2
              ? 'On attend les autres.'
              : 'Il faut être deux : invitez, ou ajoutez un robot.'}
        </p>
        <div className="salon-poche__ligne">
          <button
            type="button"
            className={`bouton-poche${pret ? ' bouton-poche--pret' : ''}`}
            aria-pressed={pret}
            onClick={() => setReady(!pret)}
          >
            {pret ? 'Prêt ✓' : 'Je suis prêt'}
          </button>
          <button type="button" className="salon-poche__regles" onClick={() => setRegles(true)}>
            Règles · {OPTION_IDS.filter((id) => view.options[id]).length}
          </button>
        </div>
      </div>

      <FeuillePoche ouverte={regles} titre="Règlement" onFermer={() => setRegles(false)}>
        <OptionsSummary options={view.options} />
        <p className="feuille-poche__intro" style={{ marginTop: 14 }}>
          Les variantes ont été choisies par le capitaine en créant la table. Le robot joue sur le serveur : il
          continue même si vous fermez cette page.
        </p>
      </FeuillePoche>
    </div>
  );
}
