/**
 * Salle d'attente : liste des joueurs présents, états prêts, code à partager,
 * rappel des variantes, et bouton prêt.
 *
 * Le serveur démarre automatiquement la partie quand 2+ joueurs sont tous
 * prêts (`startIfReady`). Il n'y a pas de bouton « Lancer » : c'est le prêt
 * qui déclenche. Les options sont fixées à la création (par l'hôte seat 0),
 * affichées ici en lecture seule.
 */

import { useStore } from '../lib/store.js';
import type { GameView } from '@bataillotom/engine';

interface LobbyProps {
  view: GameView;
  seat: number;
}

export function Lobby({ view, seat }: LobbyProps) {
  const roomCode = useStore((s) => s.roomCode);
  const readyStates = useStore((s) => s.readyStates);
  const setReady = useStore((s) => s.setReady);
  const leave = useStore((s) => s.leave);
  const pushNotice = useStore((s) => s.pushNotice);

  const playerCount = view.playerCount;
  const myReady = readyStates[seat] ?? false;
  const seats = Array.from({ length: playerCount }, (_, i) => i);
  const allReady = seats.every((s) => readyStates[s]);

  const copyCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      pushNotice('Code copié');
    } catch {
      pushNotice(`Code : ${roomCode}`);
    }
  };

  return (
    <div className="table-felt relative min-h-full overflow-auto p-5">
      <main className="panel relative z-10 mx-auto flex w-[min(44rem,100%)] flex-col gap-5">
        <header className="lobby__header">
          <div>
            <p className="lobby__code-label">CODE DE LA ROOM</p>
            {roomCode ? (
              <button
                type="button"
                onClick={() => void copyCode()}
                className="lobby__code tnum"
                title="Copier le code"
              >
                {roomCode}
              </button>
            ) : (
              <p className="lobby__code lobby__code--pending">…</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => leave()}
            className="secondary-button"
          >
            Quitter
          </button>
        </header>

        <section className="lobby__seats">
          <h2 className="section-title">JOUEURS ({playerCount})</h2>
          <div className="seats-grid">
            {seats.map((s) => (
              <SeatRow
                key={s}
                seat={s}
                isMe={s === seat}
                isHost={s === 0}
                ready={readyStates[s] ?? false}
              />
            ))}
          </div>
        </section>

        <section className="lobby__options">
          <h2 className="section-title">VARIANTES</h2>
          <OptionsReadOnly view={view} />
          <p className="lobby__options-hint">
            Les variantes sont fixées par l’hôte (seat 0) à la création de la room.
          </p>
        </section>

        <div className="lobby__ready-area">
          <button
            type="button"
            onClick={() => void setReady(!myReady)}
            className={myReady ? 'primary-button' : 'secondary-button'}
          >
            {myReady ? 'Prêt ✓' : 'Marquer prêt'}
          </button>
          <p className="lobby__ready-hint">
            {allReady
              ? 'Tout le monde est prêt — la partie va démarrer…'
              : 'La partie démarre automatiquement quand tous sont prêts.'}
          </p>
        </div>
      </main>
    </div>
  );
}

function SeatRow({
  seat,
  isMe,
  isHost,
  ready,
}: {
  seat: number;
  isMe: boolean;
  isHost: boolean;
  ready: boolean;
}) {
  return (
    <div
      className={`seat-row${isMe ? ' seat-row--me' : ''}${ready ? ' seat-row--ready' : ''}`}
    >
      <span className="seat-row__avatar">{seat + 1}</span>
      <span className="seat-row__name">
        Joueur {seat + 1}
        {isMe && <span className="seat-row__me"> (vous)</span>}
      </span>
      {isHost && <span className="seat-row__host">HÔTE</span>}
      <span className={`seat-row__state${ready ? ' seat-row__state--ready' : ''}`}>
        {ready ? 'PRÊT' : 'EN ATTENTE'}
      </span>
    </div>
  );
}

function OptionsReadOnly({ view }: { view: GameView }) {
  // Affiche les options en lecture seule depuis la vue (pas d'event update).
  const options = view.options;
  const active = Object.entries(options)
    .filter(([, v]) => v === true)
    .map(([k]) => k);
  return (
    <div className="options-readonly">
      {active.length === 0 ? (
        <span className="options-readonly__none">Variantes de base (paire seule)</span>
      ) : (
        active.map((k) => (
          <span key={k} className="options-readonly__chip">
            {OPTION_SHORT_LABELS[k as keyof typeof OPTION_SHORT_LABELS] ?? k}
          </span>
        ))
      )}
    </div>
  );
}

const OPTION_SHORT_LABELS: Record<string, string> = {
  figuresPaient: 'Figures paient',
  sandwich: 'Sandwich',
  suite: 'Suite',
  mariage: 'Mariage',
  topBottom: 'Top-Bottom',
  quatreMemes: 'Quatre mêmes',
  slapIn: 'Slap-in',
  deuxJeux: 'Deux jeux',
};
