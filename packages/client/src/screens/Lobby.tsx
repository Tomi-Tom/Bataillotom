/**
 * Le salon.
 *
 * Trois choses y manquaient, et elles se voient toutes les trois au premier
 * coup d'œil : un lien d'invitation (on dictait le code à l'oral), un moyen de
 * jouer quand personne n'est là (les robots du moteur n'étaient branchés nulle
 * part), et une sortie vers le hub.
 *
 * Une quatrième était un mensonge : seul à la table, le salon affichait
 * « Joueur 2 — EN ATTENTE » et faisait attendre un invité qui n'existait pas.
 * Le serveur publie `playerCount = Math.max(2, activeCount)` et **aucune
 * occupation par siège** ; on ne dessine donc comme occupés que les sièges
 * qu'on peut prouver — le mien, ceux qui se sont déclarés prêts, et ceux de
 * mes robots — et les autres disent « Place libre ». Le correctif propre est
 * un champ d'occupation dans `room:state`.
 */

import { useState } from 'react';

import type { GameView } from '@bataillotom/engine';

import { seatOf } from '../anim/tokens.js';
import { BackToHub } from '../components/BackToHub.js';
import { OptionsSummary } from '../components/Options.js';
import { leaveTable, setReady } from '../lib/actions.js';
import { BOT_LEVEL_LABEL, addBot, type BotLevel } from '../lib/bot.js';
import { invitationLink } from '../lib/router.js';
import { useStore } from '../lib/store.js';

interface LobbyProps {
  view: GameView;
  seat: number;
}

export function Lobby({ view, seat }: LobbyProps) {
  const roomCode = useStore((state) => state.roomCode);
  const readyStates = useStore((state) => state.readyStates);
  const botSeats = useStore((state) => state.botSeats);
  const setBotSeats = useStore((state) => state.setBotSeats);
  const pushNotice = useStore((state) => state.pushNotice);
  const nameOf = useStore((state) => state.myName);

  const [level, setLevel] = useState<BotLevel>('correct');
  const [adding, setAdding] = useState(false);

  const myReady = readyStates[seat] === true;
  const readyCount = readyStates.filter(Boolean).length;

  // Ce qu'on peut prouver : les sièges qu'on a vus vivre.
  const known = new Set<number>([seat, ...botSeats]);
  readyStates.forEach((ready, index) => {
    if (ready) known.add(index);
  });
  // Au-delà de deux, `playerCount` vaut exactement le nombre de sièges occupés
  // (le `Math.max(2, …)` du serveur ne ment que sur le cas « tout seul »).
  const highestKnown = Math.max(...known) + 1;
  const rows = Math.min(8, Math.max(view.playerCount, highestKnown, 2));
  const seats = Array.from({ length: rows }, (_, index) => index);
  const certainCount = view.playerCount > 2 ? view.playerCount : 0;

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
    if (roomCode === null || adding) return;
    setAdding(true);
    const result = await addBot(roomCode, level, setBotSeats);
    setAdding(false);
    if (result === undefined) {
      pushNotice('Le serveur a refusé le robot (table pleine ou partie commencée).', 'error');
      return;
    }
    pushNotice(`Robot installé au siège ${String(result + 1)}.`);
  };

  return (
    <div className="felt lobby">
      <main className="panel lobby__panel">
        <header className="lobby__head">
          <div>
            <p className="lobby__label">Lien d’invitation</p>
            <button type="button" className="lobby__link" onClick={() => void copy()}>
              <span className="lobby__code tnum">{roomCode ?? '····'}</span>
              <span className="lobby__url">{link ?? 'en attente du serveur…'}</span>
              <span className="lobby__copy" aria-hidden="true">
                copier
              </span>
            </button>
          </div>
          <div className="lobby__head-actions">
            <BackToHub />
            <button type="button" onClick={leaveTable} className="button button--ghost">
              Quitter
            </button>
          </div>
        </header>

        <section aria-labelledby="lobby-seats">
          <h2 id="lobby-seats" className="section-title">
            À table
          </h2>
          <ul className="lobby__seats">
            {seats.map((index) => {
              const identity = seatOf(index);
              const isMe = index === seat;
              const isBot = botSeats.includes(index);
              const ready = readyStates[index] === true;
              const occupied = known.has(index) || index < certainCount;
              const label = isMe
                ? `${nameOf.length > 0 ? nameOf : 'Vous'} (vous)`
                : isBot
                  ? `Robot · ${BOT_LEVEL_LABEL[level]}`
                  : occupied
                    ? `Joueur ${String(index + 1)}`
                    : 'Place libre';
              return (
                <li
                  key={index}
                  className={`lobby__seat${ready ? ' lobby__seat--ready' : ''}${occupied ? '' : ' lobby__seat--free'}`}
                  style={{ '--seat-color': identity.color, '--seat-ink': identity.ink } as React.CSSProperties}
                >
                  <span className={`chip motif-${identity.motif}`} aria-hidden="true">
                    <span className="chip__mark">{identity.mark}</span>
                  </span>
                  <span className="lobby__seat-name">{label}</span>
                  {index === 0 && <span className="lobby__host">hôte</span>}
                  <span className="lobby__seat-state">
                    {!occupied ? '—' : ready ? 'prêt' : 'pas prêt'}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="lobby-bots" className="lobby__bots">
          <h2 id="lobby-bots" className="section-title">
            Robots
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
              disabled={adding || roomCode === null}
            >
              {adding ? 'Installation…' : '+ Ajouter un robot'}
            </button>
          </div>
          <p className="lobby__note">
            Le serveur n’a pas de siège automatique : un robot est un client
            ouvert depuis cet onglet, et il s’en va si vous le fermez.
          </p>
        </section>

        <section aria-labelledby="lobby-options">
          <h2 id="lobby-options" className="section-title">
            Variantes
          </h2>
          <OptionsSummary options={view.options} />
          <p className="lobby__note">Fixées par l’hôte à la création de la table.</p>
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
                : 'La partie démarre dès que tout le monde est prêt.'
              : readyCount >= 2
                ? 'Tout le monde est prêt — la partie démarre.'
                : `Il faut au moins 2 joueurs prêts (${String(readyCount)} pour l’instant).`}
          </p>
        </div>
      </main>
    </div>
  );
}
