/**
 * La table.
 *
 * Quatre bandes sur un axe vertical unique, et pas une de plus :
 *
 *   1. les adversaires, en rangée qui se comprime (18 % de la hauteur) ;
 *   2. le tas, au centre géométrique — le seul endroit où l'œil doit être ;
 *   3. la bande de verdict, réservée en permanence, vide la plupart du temps ;
 *   4. moi, dont toute la surface devient le geste de pose à mon tour.
 *
 * L'écran précédent faisait exactement l'inverse : un tas de 110 px coincé en
 * haut, un bouton rouge de 200 px au centre optique, et un panneau de main vide
 * de 400 px en bas. L'œil était attiré par le seul élément qui ne portait
 * aucune information.
 *
 * LA ZONE DE TAP RECOUVRE TOUT : le tas, le feutre libre, la bande basse, la
 * barre d'espace et la touche Entrée. Il n'y a plus de bouton de tap. Le
 * clavier est le périphérique le plus rapide qui existe — environ 15 ms contre
 * 35 pour un clic de souris — et ne pas le câbler, c'est plafonner le jeu.
 */

import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import type { GameView } from '@bataillotom/engine';

import { SHAKE_MS } from '../anim/tokens.js';
import { Claque } from '../components/Claque.js';
import { Enseigne } from '../components/Enseigne.js';
import { FlightLayer } from '../components/FlightLayer.js';
import { GameOver } from '../components/GameOver.js';
import { MyBand } from '../components/MyBand.js';
import { PaquetPoche } from '../components/poche/PaquetPoche.js';
import { PileStage, type Point } from '../components/PileStage.js';
import { SeatStrip } from '../components/SeatStrip.js';
import { VerdictLane } from '../components/VerdictLane.js';
import { leaveTable, pose, rematch, slap } from '../lib/actions.js';
import { medianRtt } from '../lib/clock.js';
import { useTelephone } from '../lib/telephone.js';
import { cardsInPlay, finParMortSubite, mortSubiteLabel, opponentOrder } from '../lib/table.js';
import { publierScene } from '../decor/scene.js';
import { nameOfSeat, useStore } from '../lib/store.js';

interface TableProps {
  view: GameView;
  seat: number;
}

export function Table({ view, seat }: TableProps) {
  const stage = useStore((state) => state.stage);
  const verdict = useStore((state) => state.verdict);
  const tableVerdict = useStore((state) => state.tableVerdict);
  const deadline = useStore((state) => state.deadline);
  const clockOffset = useStore((state) => state.clockOffset);
  const shakeKey = useStore((state) => state.shakeKey);
  const rttSamples = useStore((state) => state.rttSamples);
  const tally = useStore((state) => state.tally);
  const seatsInfo = useStore((state) => state.seats);

  const telephone = useTelephone();
  const rtt = medianRtt(rttSamples);
  const gameOver = view.phase === 'over';
  const opponents = useMemo(
    () => opponentOrder(view.playerCount, seat),
    [view.playerCount, seat],
  );
  const total = cardsInPlay(view);
  const preavis = mortSubiteLabel(view);
  // Lu à l'appel plutôt que capturé : le nom d'un siège ne doit pas faire
  // redessiner la table, et une référence instable casserait les mémos.
  const nameOf = useCallback((s: number) => nameOfSeat(useStore.getState(), s), []);

  /* --- Où voler : on mesure, on ne devine pas --- */
  const seatNodes = useRef(new Map<number, HTMLElement>());
  const pileNode = useRef<HTMLDivElement | null>(null);

  const register = useCallback((s: number, node: HTMLElement | null) => {
    if (node === null) seatNodes.current.delete(s);
    else seatNodes.current.set(s, node);
  }, []);

  const registerMine = useCallback(
    (node: HTMLElement | null) => register(seat, node),
    [register, seat],
  );

  const seatPoint = useCallback((target: number): Point | null => {
    const node = seatNodes.current.get(target);
    const pile = pileNode.current;
    if (node === undefined || pile === null) return null;
    const a = node.getBoundingClientRect();
    const b = pile.getBoundingClientRect();
    return {
      x: a.left + a.width / 2 - (b.left + b.width / 2),
      y: a.top + a.height / 2 - (b.top + b.height / 2),
    };
  }, []);

  const seatRect = useCallback((target: number) => {
    const node = seatNodes.current.get(target);
    return node === undefined ? null : node.getBoundingClientRect();
  }, []);

  const seatNode = useCallback((target: number) => seatNodes.current.get(target) ?? null, []);
  const pileRect = useCallback(() => pileNode.current?.getBoundingClientRect() ?? null, []);
  const burnedRect = useCallback(
    () => document.querySelector('.burned')?.getBoundingClientRect() ?? null,
    [],
  );

  /* --- Le clavier --- */

  const myTurn =
    (view.phase === 'pose' && view.turn === seat) ||
    (view.phase === 'defi' && view.defiSeat === seat);

  useEffect(() => {
    if (gameOver) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== ' ' && event.key !== 'Enter' && event.code !== 'Space') return;
      // Une touche maintenue ne mitraille pas le serveur : R21 brûlerait une
      // carte à chaque répétition.
      if (event.repeat) return;
      // Menu ouvert : le clavier lui appartient.
      if (document.querySelector('.fenetre') !== null) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable) return;
      }
      // On empêche l'activation du bouton focalisé : sans cela l'espace
      // déclencherait la pose deux fois, ici et par le clic simulé.
      event.preventDefault();

      // Les deux états s'excluent, donc aucune ambiguïté : fenêtre ouverte, on
      // tape ; sinon, si c'est mon tour, on pose ; sinon on tape quand même —
      // le serveur arbitre, et un tap hors fenêtre est une décision du joueur.
      if (view.phase === 'tap-window') slap();
      else if (myTurn) pose();
      else slap();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view.phase, myTurn, gameOver]);

  /* --- La secousse : le seul évènement du jeu qui y a droit --- */
  const zincRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (shakeKey === 0) return;
    const node = zincRef.current;
    if (node === null) return;
    node.classList.remove('zinc--shake');
    // Reflow forcé : sans lui, retirer puis remettre la classe dans la même
    // image ne rejoue pas l'animation.
    void node.offsetWidth;
    node.classList.add('zinc--shake');
    const timer = setTimeout(() => node.classList.remove('zinc--shake'), SHAKE_MS + 40);
    return () => clearTimeout(timer);
  }, [shakeKey]);

  /* --- Ce que le tableau doit savoir : où est le tas, qui a la main ---
     Le tas est publié au montage et quand la fenêtre change de taille, pas
     à chaque carte : sa boîte s'élargit avec l'éventail, mais son centre et
     sa hauteur ne bougent pas, et repeindre le tableau en pleine partie
     coûtait une image entière. Le siège actif n'intéresse que la lumière du
     palier haut. */
  const activeSeat =
    view.phase === 'over' ? null : view.phase === 'defi' ? view.defiSeat : view.phase === 'pose' ? view.turn : null;
  useEffect(() => {
    const publier = (): void => {
      const box = pileNode.current?.getBoundingClientRect();
      const tas = box === undefined || box.width === 0 ? null : { x: box.left, y: box.top, w: box.width, h: box.height };
      publierScene({ tas });
    };
    publier();
    let minuterie: ReturnType<typeof setTimeout> | null = null;
    const surTaille = (): void => {
      if (minuterie !== null) clearTimeout(minuterie);
      minuterie = setTimeout(publier, 120);
    };
    window.addEventListener('resize', surTaille);
    return () => {
      window.removeEventListener('resize', surTaille);
      if (minuterie !== null) clearTimeout(minuterie);
    };
  }, []);
  useEffect(() => {
    if (document.documentElement.dataset.palier !== 'haut') return;
    const a = activeSeat === null ? null : (seatNodes.current.get(activeSeat)?.getBoundingClientRect() ?? null);
    publierScene({ actif: a === null ? null : { x: a.left + a.width / 2, y: a.top + a.height / 2 } });
  }, [activeSeat]);
  // En quittant la table, le tableau reprend le rond central par défaut.
  useEffect(() => () => publierScene({ tas: null, actif: null }), []);

  return (
    <div
      ref={zincRef}
      className={`zinc table${view.phase === 'tap-window' ? ' zinc--neon' : ''}`}
      onPointerDown={
        // Au téléphone, on tape partout : les sièges et les bords comptent
        // autant que le tas. Seuls mon paquet et les boutons font exception.
        telephone
          ? (event) => {
              if (gameOver || event.defaultPrevented) return;
              if (event.target instanceof Element && event.target.closest('button, .paquet') !== null) return;
              event.preventDefault();
              slap();
            }
          : undefined
      }
    >
      {/*
        Le seul geste du jeu doit s'énoncer. Il était injouable au clavier :
        bouton focalisé, Entrée pressée, rien ne se passait — et rien nulle
        part ne disait comment taper.
      */}
      <h1 className="sr-only">Bataillotom — la table</h1>
      <p className="sr-only">
        Barre d’espace ou Entrée : taper sur le tas quand un déclencheur sort,
        et poser la carte du dessus quand c’est votre tour.{' '}
        {telephone
          ? 'Votre paquet, en bas, pose la carte. Tout le reste de l’écran tape.'
          : 'Le tas, le feutre et la bande du bas sont aussi des zones de tap.'}
      </p>

      {/* Le panneau du quatrième arbitre, dans le coin : rouge, vert, ambre. */}
      <Enseigne view={view} stage={stage} seat={seat} />

      <SeatStrip
        view={view}
        stage={stage}
        seats={opponents}
        mySeat={seat}
        totalCards={total}
        nameOf={nameOf}
        turnDeadline={deadline?.kind === 'turn' ? deadline.at : null}
        clockOffset={clockOffset}
        seatsInfo={seatsInfo}
        register={register}
      />

      <main
        className="table__center"
        aria-label="La table"
        onPointerDown={(event) => {
          // Tout le feutre libre est zone de tap. On ignore les gestes partis
          // d'un vrai bouton : la bande basse pose, elle ne tape pas.
          if (event.target instanceof HTMLElement && event.target.closest('button') !== null) return;
          if (gameOver) return;
          // Le tas a déjà frappé pour ce doigt : un geste, une seule claque.
          if (event.defaultPrevented) return;
          event.preventDefault();
          slap();
        }}
      >
        {/* R24 bis : la fin annoncée se voit venir, elle ne tombe pas. */}
        {preavis !== null && (
          <p className="mort-subite" role="status">
            {preavis}
          </p>
        )}

        <PileStage
          view={view}
          stage={stage}
          seat={seat}
          tapDeadline={deadline?.kind === 'tap' ? deadline.at : null}
          tapDurationMs={deadline?.kind === 'tap' ? deadline.durationMs : null}
          clockOffset={clockOffset}
          seatPoint={seatPoint}
          seatRect={seatRect}
          onTap={slap}
          pileRef={(node) => {
            pileNode.current = node;
          }}
        />

        <VerdictLane card={verdict} table={tableVerdict} mySeat={seat} />
      </main>

      {telephone ? (
        <PaquetPoche
          view={view}
          seat={seat}
          name={nameOf(seat)}
          rttMs={rtt}
          burnKey={stage.burn?.seat === seat ? stage.burn.key : 0}
          shownCount={stage.handCounts[seat]}
          onPose={pose}
          register={registerMine}
        />
      ) : (
      <MyBand
        view={view}
        seat={seat}
        name={nameOf(seat)}
        totalCards={total}
        rttMs={rtt}
        burnKey={stage.burn?.seat === seat ? stage.burn.key : 0}
        shownCount={stage.handCounts[seat]}
        onPose={pose}
        register={registerMine}
      />
      )}

      <Claque seatRect={seatRect} pileRect={pileRect} tableRef={zincRef} />

      <FlightLayer
        stage={stage}
        seatRect={seatRect}
        seatNode={seatNode}
        pileRect={pileRect}
        burnedRect={burnedRect}
      />

      <AnimatePresence>
        {gameOver && (
          <GameOver
            youWon={view.winner === seat}
            winnerName={nameOf(view.winner ?? 0)}
            mortSubite={finParMortSubite(view)}
            tally={tally}
            isHost={seat === 0}
            onRematch={() => void rematch()}
            onLeave={leaveTable}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
