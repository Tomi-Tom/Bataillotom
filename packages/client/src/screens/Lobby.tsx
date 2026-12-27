/**
 * Le salon.
 *
 * Trois choses y manquaient, et elles se voient toutes les trois au premier
 * coup d'œil : un lien d'invitation (on dictait le code à l'oral), un moyen de
 * jouer quand personne n'est là, et une sortie vers le hub.
 *
 * Une quatrième était un mensonge : seul à la table, le salon affichait
 * « Joueur 2 — EN ATTENTE » et faisait attendre un invité qui n'existait pas.
 * Le siège se lit désormais dans l'occupation publiée par le serveur, qui dit
 * pour chaque place si elle est prise, par qui, et si c'est un robot. Plus rien
 * n'est déduit ici.
 */

import { useState } from 'react';

import type { BotLevel, GameView } from '@bataillotom/engine';
import { LienArcade } from '@tombp/arcade';

import { seatOf } from '../anim/tokens.js';
import { OptionsSummary } from '../components/Options.js';
import { initialOf } from '../components/SeatStrip.js';
import { SalonPoche } from '../components/poche/SalonPoche.js';
import { Maillot } from '../vestiaire/objets.js';
import { addBot, leaveTable, removeBot, setReady } from '../lib/actions.js';
import { invitationLink } from '../lib/router.js';
import { seatStatusLabel } from '../lib/table.js';
import { useStore } from '../lib/store.js';
import { useTelephone } from '../lib/telephone.js';

/** Ce qu'on met sur les trois niveaux du serveur, côté écran. */
export const BOT_LEVEL_LABEL: Record<BotLevel, string> = {
  debonnaire: 'Débonnaire',
  correct: 'Correct',
  sale: 'Sale bête',
};

export interface LobbyProps {
  view: GameView;
  seat: number;
}

export function Lobby(props: LobbyProps) {
  return useTelephone() ? <SalonPoche {...props} /> : <SalonBureau {...props} />;
}

function SalonBureau({ view, seat }: LobbyProps) {
  const roomCode = useStore((state) => state.roomCode);
  const readyStates = useStore((state) => state.readyStates);
  const seats = useStore((state) => state.seats);
  const pushNotice = useStore((state) => state.pushNotice);
  const nameOf = useStore((state) => state.myName);

  const [level, setLevel] = useState<BotLevel>('correct');
  const [adding, setAdding] = useState(false);

  const myReady = readyStates[seat] === true;
  const readyCount = readyStates.filter(Boolean).length;

  // Autant de lignes que de sièges publiés, deux au minimum tant que le
  // serveur n'a pas encore parlé.
  const rows = Math.max(seats.length, 2);
  const free = seats.some((info) => !info.occupied);

  const link = roomCode === null ? null : invitationLink(roomCode, location.origin);

  const copy = async (): Promise<void> => {
    if (link === null) return;
    try {
      await navigator.clipboard.writeText(link);
      pushNotice('Lien d’invitation copié.');
    } catch {
      pushNotice(`Lien : ${link}`);
    }
  };

  const install = async (): Promise<void> => {
    if (adding) return;
    setAdding(true);
    const result = await addBot(level);
    setAdding(false);
    if (result === undefined) return;
    pushNotice(`Robot installé au siège ${String(result + 1)}.`);
  };

  return (
    <div className="zinc lobby">
      {/* Le panneau du quatrième arbitre, à la place exacte qu'il aura à la
          table : ici il affiche le code à dicter, là il dira ATTENDEZ. */}
      <div className="enseigne enseigne--salon">
        <button type="button" className="lobby__link led-panneau led-panneau--ambre" onClick={() => void copy()}>
          <span className="lobby__code lobby__code--big led-panneau__mot tnum">{roomCode ?? '····'}</span>
          <span className="lobby__copy">copier le lien</span>
          <i className="led-panneau__poignee" aria-hidden="true" />
        </button>
      </div>

      {/* La feuille de match, posée sur le rond central du tableau : c'est
          là que le tas tombera quand elle s'en ira. */}
      <main className="planchette feuille lobby__panel">
        <span className="planchette__pince" aria-hidden="true" />
        <header className="lobby__head">
          <div className="lobby__bar">
            <LienArcade id="TBP-005" />
            <button type="button" onClick={leaveTable} className="button button--ghost">
              Quitter
            </button>
          </div>
          <h1 className="home__title">Feuille de match</h1>
          <p className="lobby__url">
            <span className="lobby__label">Lien d’invitation</span> {link ?? 'en attente du serveur…'}
          </p>
        </header>

        <section aria-labelledby="lobby-seats">
          <h2 id="lobby-seats" className="section-title">
            Composition
          </h2>
          <ul className="lobby__seats lobby__seats--compact">
            {Array.from({ length: rows }, (_, index) => index).map((index) => {
              const identity = seatOf(index);
              const info = seats[index];
              const isMe = index === seat;
              const isBot = info?.isBot === true;
              const occupied = info?.occupied === true;
              const ready = info?.ready === true || readyStates[index] === true;
              const status = occupied ? seatStatusLabel(info) : null;
              const label = isMe
                ? `${nameOf.length > 0 ? nameOf : 'Vous'} (vous)`
                : !occupied
                  ? 'Place libre'
                  : info !== undefined && info.name.length > 0
                    ? info.name
                    : isBot
                      ? `Robot ${String(index + 1)}`
                      : `Joueur ${String(index + 1)}`;
              return (
                <li
                  key={index}
                  className={`lobby__seat${ready ? ' lobby__seat--ready' : ''}${occupied ? '' : ' lobby__seat--free'}`}
                  style={{ '--seat-color': identity.color, '--seat-ink': identity.ink } as React.CSSProperties}
                >
                  <Maillot
                    identity={identity}
                    initiale={occupied ? initialOf(isMe ? nameOf : (info?.name ?? ''), identity.mark) : '?'}
                    className="lobby__maillot"
                  />
                  <span className="lobby__seat-name">{label}</span>
                  {index === 0 && <span className="lobby__host brassard" title="Capitaine : l’hôte">C</span>}
                  {isBot && (
                    <button
                      type="button"
                      className="lobby__seat-drop"
                      onClick={() => void removeBot(index)}
                      aria-label={`Retirer le robot du siège ${String(index + 1)}`}
                    >
                      retirer
                    </button>
                  )}
                  <span className="lobby__seat-state">
                    {!occupied ? '—' : (status ?? (ready ? 'prêt ✓' : 'pas prêt'))}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="lobby-bots" className="lobby__bots">
          <h2 id="lobby-bots" className="section-title">
            Remplaçants (robots)
          </h2>
          <div className="lobby__bot-row">
            <label className="field field--inline">
              <span className="field__label">Niveau</span>
              <select
                className="field__input"
                value={level}
                onChange={(event) => setLevel(event.target.value as BotLevel)}
              >
                {(Object.keys(BOT_LEVEL_LABEL) as BotLevel[]).map((id) => (
                  <option key={id} value={id}>
                    {BOT_LEVEL_LABEL[id]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button button--ghost"
              onClick={() => void install()}
              disabled={adding || roomCode === null || !free}
            >
              {adding ? 'Installation…' : '+ Ajouter un robot'}
            </button>
          </div>
          <p className="lobby__note">
            {free
              ? 'Le robot vit sur le serveur : il continue de jouer même si vous fermez cet onglet.'
              : 'La table est complète.'}
          </p>
        </section>

        <section aria-labelledby="lobby-options">
          <h2 id="lobby-options" className="section-title">
            Règlement
          </h2>
          <OptionsSummary options={view.options} />
          <p className="lobby__note">Fixé par le capitaine à la création de la table.</p>
        </section>

        <div className="lobby__foot">
          <button
            type="button"
            onClick={() => setReady(!myReady)}
            className={`button ${myReady ? 'button--primary' : 'button--ghost'}`}
          >
            {myReady ? 'Prêt ✓' : 'Je suis prêt'}
          </button>
          {/* Un bouton qui explique ce qui manque, jamais un bouton muet. */}
          <p className="lobby__hint">
            {!myReady
              ? readyCount >= 1
                ? 'Les autres attendent votre feu vert.'
                : 'Le coup d’envoi est donné dès que tout le monde est prêt.'
              : readyCount >= 2
                ? 'Tout le monde est prêt — coup d’envoi.'
                : `Il faut au moins 2 joueurs prêts (${String(readyCount)} pour l’instant).`}
          </p>
        </div>
      </main>
    </div>
  );
}
