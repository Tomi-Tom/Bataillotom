/**
 * La bande centrale : le tas, et tout ce qui lui arrive.
 *
 * C'est le seul endroit où l'œil doit être, donc le seul endroit qui a le
 * droit de bouger. Cinq choses s'y superposent, dans cet ordre de profondeur :
 * le cimetière des brûlées, la tranche du tas, les cartes elles-mêmes,
 * l'anneau de la fenêtre de tap, et le voile du défi.
 *
 * Deux règles de mise en page qui ne se négocient pas :
 *
 *  - **la zone de tap, c'est le tas** — plus de bouton rouge posé à 200 px de
 *    l'endroit que l'œil regarde. La main frappe là où l'œil est ;
 *  - **rien ne change de taille ni de position pendant une fenêtre de tap**.
 *    Seuls la couleur, l'ombre et l'anneau ont le droit de bouger. Un élément
 *    qui se déplace sous l'œil au moment décisif est une faute.
 *
 * Les cartes sont décalées de 46 % de leur largeur, pas de 14 px sur 96 : on
 * demande au joueur de reconnaître un motif à trois termes, il faut donc que
 * trois termes soient visibles. C'est la première cause de l'illisibilité
 * mesurée à l'audit, avant même le rythme.
 */

import { AnimatePresence, motion, useAnimationControls } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { rankOf, triesFor, type Card, type GameView, type Rank } from '@bataillotom/engine';

import {
  CARD_TILT_MAX_DEG,
  MY_POSE_FLIGHT_MS,
  PILE_SETTLE_PX,
  POSE_EASE,
  POSE_FLIGHT_MS,
  POSE_START_SCALE,
  CAPTURE_CRUSH_MS,
  CAPTURE_MAX_BACKS,
  CAPTURE_MS,
  CAPTURE_STAGGER_MS,
  PILE_SETTLE_MS,
  RING_CLOSE_MS,
  SPRING,
  TAP_WAVE_MS,
  prefersReducedMotion,
  seatOf,
} from '../anim/tokens.js';
import { RING_URGENT_MS, elapsedRatio } from '../lib/clock.js';
import { poseOrigin, type Box } from '../lib/flight.js';
import { setPressFeedback } from '../lib/pressFeedback.js';
import type { Stage, StageDefi } from '../lib/queue.js';
import { cardsWord, centerCall, rankName } from '../lib/table.js';
import { Plot } from '../vestiaire/objets.js';
import { CardBack, CardFace } from './CardFace.js';
import { CountRoll } from './CountRoll.js';

/** Cartes du tas montrées de face. Le sandwich et la suite en demandent 3. */
const FAN = 3;
/** Cartes enfouies dessinées en désordre sous l'éventail. */
const BURIED_SHOWN = 6;
/** Au-delà, les brûlées deviennent un compteur. */
const MAX_BURNED = 6;

export interface Point {
  x: number;
  y: number;
}

interface PileStageProps {
  view: GameView;
  stage: Stage;
  seat: number;
  /** Échéance de la fenêtre de tap, dans l'horloge locale, ou `null`. */
  tapDeadline: number | null;
  tapDurationMs: number | null;
  clockOffset: number | null;
  /** Où se trouve un siège à l'écran, relativement au tas. */
  seatPoint: (seat: number) => Point | null;
  /** La boîte d'un siège à l'écran (ma bande pour mon siège). */
  seatRect: (seat: number) => Box | null;
  onTap: () => void;
  pileRef: (node: HTMLDivElement | null) => void;
}

export function PileStage({
  view,
  stage,
  seat,
  tapDeadline,
  tapDurationMs,
  clockOffset,
  seatPoint,
  seatRect,
  onTap,
  pileRef,
}: PileStageProps) {
  const armed = stage.armed;
  // Un défi peut rester ouvert pendant une fenêtre de claque (option
  // `claqueEnDefi`) : on le lit dans ses champs, pas dans la phase.
  // Le défi RACONTÉ (`stage.defi`) : la vue l'annonçait avant que la figure
  // ne soit posée à l'écran.
  const defi = stage.defi;
  const inDefi = defi !== null;
  // La figure qui a ouvert le défi : la dernière de ce rang encore au tas.
  const figureAt = defi === null ? -1 : lastIndexOfRank(stage.pile, defi.rank);
  // L'anneau n'apparaît QUE si un déclencheur existe : jamais avant, sous peine
  // de trahir le coup. Toute aide anticipatoire est un bot déguisé en interface.
  const ringVisible = view.phase === 'tap-window' && armed.length > 0;

  const cards = stage.pile;
  const windowStart = Math.max(0, cards.length - FAN);
  const fanned = cards.slice(windowStart);
  const buried = windowStart;


  /**
   * `pile-settle` — le ressaut d'un millimètre quand une carte touche le tas.
   *
   * Le jeton était posé dans `tokens.ts` depuis le début et n'avait jamais été
   * branché. Il l'est par le geste de la carte qui claque : sans lui, une carte
   * inclinée arrive sur un tas parfaitement immobile, ce qui trahit le
   * mouvement. Piloté par `useAnimationControls` plutôt que par une `key` : une
   * clé qui change remonterait l'éventail entier, et toutes les cartes
   * rejoueraient leur arrivée à chaque pose.
   */
  const settle = useAnimationControls();

  // `tap-press` — l'onde, 220 ms, peinte à l'image suivant le geste.
  const waveRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    setPressFeedback(() => {
      const node = waveRef.current;
      if (node === null || typeof node.animate !== 'function') return;
      node.animate(
        [
          { transform: 'scale(0.2)', opacity: 0.55 },
          { transform: 'scale(1.35)', opacity: 0 },
        ],
        { duration: TAP_WAVE_MS, easing: 'ease-out' },
      );
    });
    return () => setPressFeedback(null);
  }, []);
  useEffect(() => {
    if (cards.length === 0) return;
    void settle.start({
      y: [0, PILE_SETTLE_PX, 0],
      transition: { duration: PILE_SETTLE_MS / 1000, times: [0, 0.4, 1], ease: 'easeOut' },
    });
  }, [cards.length, settle]);

  return (
    <div className="stage">
      {/* Le défi s'annonce AU-DESSUS du tas, dans sa propre ligne : posé sur
          le tas, son disque cachait l'index de la carte du milieu, et le
          voile gris éteignait le tas 72 à 88 % de la partie (audit table,
          § 1.6). */}
      <div className="stage__mark">{defi !== null && <DefiMark defi={defi} />}</div>
      <div className="stage__inner">
        {/* Le cimetière : à part, décalé, désaturé. La mémoire des fautes. */}
        <BurnedStack count={stage.burnedCount} />

        {/* Le compte du tas, permanent : pendant un défi — 72 à 88 % du temps —
            la légende le remplaçait par le rang, et l'enjeu disparaissait
            justement quand il grossissait (audit table, § 1.5). */}
        <PileCount count={cards.length} />

        <div
          ref={pileRef}
          className={`pile${inDefi ? ' pile--defi' : ''}${ringVisible ? ' pile--armed' : ''}`}
          onPointerDown={(event) => {
            // `pointerdown` et non `mousedown` : un seul chemin pour la souris,
            // le tactile et le stylet, et pas de `mousedown` de compatibilité
            // qui doublerait le tap sur mobile.
            event.preventDefault();
            onTap();
          }}
          role="group"
          aria-label={
            cards.length === 0
              ? 'Tas vide'
              : `Le tas, ${cardsWord(cards.length)}, de la plus ancienne à la plus récente`
          }
        >
          <TapRing
            visible={ringVisible}
            deadline={tapDeadline}
            durationMs={tapDurationMs}
            offset={clockOffset}
            locked={false}
          />

          <motion.div
            className="pile__fan"
            animate={settle}
            // Le tas monte d'autant que sa tranche s'épaissit.
            style={{ top: `${String(-Math.min(Math.ceil(buried / 2), 14) * 1.6)}px` }}
          >
            {/* Les cartes enfouies : une épaisseur sous l'éventail, une tranche
                par carte. Leurs « liserés » de 4 px sur toute la hauteur de la
                carte faisaient une barre sombre de 738 px en 1920, détachée du
                tas, qui ressemblait à un défaut (audit table, § 1.5). */}
            {buried > 0 && (
              <span className="pile__depth" style={{ boxShadow: depthShadow(buried) }} aria-hidden="true" />
            )}

            {/* Le dessous du tas, en désordre : les six dernières cartes
                enfouies, chacune à sa place tirée d'elle-même — stable, rien
                ne tremble d'un rendu à l'autre. Des dos de face cachée par
                l'éventail : on ne voit que leurs bords qui dépassent. */}
            {cards.slice(Math.max(0, windowStart - BURIED_SHOWN), windowStart).map((card, index, all) => {
              const position = windowStart - all.length + index;
              const m = messOf(card, position);
              return (
                <span
                  key={`b${String(position)}-${card}`}
                  className="pile__buried"
                  style={{ transform: `translate(${m.x.toFixed(1)}%, ${m.y.toFixed(1)}%) rotate(${m.r.toFixed(1)}deg)` }}
                  aria-hidden="true"
                >
                  <CardFace card={card} />
                </span>
              );
            })}

            {fanned.map((card, index) => {
              const position = windowStart + index;
              const isTop = index === fanned.length - 1;
              const dropping = isTop && stage.drop !== null && stage.drop.card === card;
              return (
                <PileCard
                  key={`${String(position)}-${card}`}
                  card={card}
                  armed={armed.includes(position)}
                  figureSeat={position === figureAt ? (defi?.challenger ?? null) : null}
                  top={isTop}
                  depth={fanned.length - 1 - index}
                  dropping={dropping}
                  fromSeat={dropping && stage.drop !== null ? stage.drop.seat : null}
                  mySeat={seat}
                  seatRect={seatRect}
                />
              );
            })}

            {/* L'emplacement vide reste dessiné, même pendant le vol du ramassage :
                le tas garde sa place (audit table, § 3 et 4.2). */}
            {cards.length === 0 && (
              <div className="pile__empty" aria-hidden="true">
                <span>rond central</span>
              </div>
            )}
          </motion.div>

          {/* L'onde du geste : elle ne dit rien du résultat, elle dit « c'est
              parti ». Toujours présente, animée sans React (`pressFeedback`). */}
          <span ref={waveRef} className="press-wave" aria-hidden="true" />

          {/* L'empreinte du gant vit dans la couche de la claque (`Claque`). */}

        </div>
      </div>

      <PileCall view={view} stage={stage} seat={seat} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Les cartes du tas                                                   */
/* ------------------------------------------------------------------ */

/**
 * L'inclinaison d'une carte, dérivée de la carte.
 *
 * Stable par construction : la même carte reçoit toujours le même angle, à
 * cette table comme à la suivante. Un `Math.random()` ici ferait trembler le
 * tas entier à chaque re-rendu — c'est-à-dire plusieurs fois par seconde
 * pendant une fenêtre de tap, exactement là où rien n'a le droit de bouger.
 */
export function tiltOf(card: Card): number {
  let h = 0;
  for (const ch of card) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return Number(((((h % 100) / 100 - 0.5) * 2 * CARD_TILT_MAX_DEG).toFixed(2)));
}

/**
 * Le désordre d'une carte enfouie, tiré de la carte et de sa place : décalage
 * en pourcentage de la carte (±15 % / ±9 %), rotation ±9°. Stable par
 * construction, comme `tiltOf`.
 */
export function messOf(card: Card, position: number): { x: number; y: number; r: number } {
  let h = position * 131 + 7;
  for (const ch of card) h = (h * 31 + ch.charCodeAt(0)) % 100003;
  const a = (h % 997) / 997;
  const b = ((h * 7) % 991) / 991;
  const c = ((h * 13) % 983) / 983;
  return { x: (a - 0.5) * 30, y: (b - 0.5) * 18, r: (c - 0.5) * 18 };
}

function PileCard({
  card,
  armed,
  figureSeat,
  top,
  depth,
  dropping,
  fromSeat,
  mySeat,
  seatRect,
}: {
  card: Card;
  armed: boolean;
  /** Le siège qui a posé la figure du défi en cours, ou `null`. */
  figureSeat: number | null;
  top: boolean;
  depth: number;
  dropping: boolean;
  fromSeat: number | null;
  mySeat: number;
  seatRect: (seat: number) => Box | null;
}) {
  const tilt = tiltOf(card);
  const ref = useRef<HTMLDivElement | null>(null);
  const controls = useAnimationControls();

  // `card-drop` : la carte quitte le BORD du siège de son poseur, petite, et
  // vient se poser — entièrement dans l'écran (`poseOrigin`). La face est à
  // opacité 1 dès la première image : on DÉPLACE, on ne révèle pas. Le départ
  // est mesuré au montage, avant la première peinture : la place de la carte
  // sur le tas n'existe qu'une fois montée.
  useLayoutEffect(() => {
    const node = ref.current;
    const seatBox = fromSeat === null ? null : seatRect(fromSeat);
    if (!dropping || node === null || seatBox === null || prefersReducedMotion()) {
      controls.set({ x: 0, y: 0, scale: 1, rotate: tilt });
      return;
    }
    const slot = node.getBoundingClientRect();
    const o = poseOrigin(seatBox, slot, { width: window.innerWidth, height: window.innerHeight }, POSE_START_SCALE);
    controls.set({ x: o.x, y: o.y, scale: POSE_START_SCALE, rotate: tilt + (o.x > 0 ? -12 : 12) });
    void controls.start({
      x: 0,
      y: 0,
      scale: 1,
      rotate: tilt,
      transition: {
        duration: (fromSeat === mySeat ? MY_POSE_FLIGHT_MS : POSE_FLIGHT_MS) / 1000,
        ease: [...POSE_EASE],
      },
    });
    // Au montage seulement : une carte déjà posée ne revole jamais.
  }, []);

  return (
    <motion.div
      ref={ref}
      className={`pile__slot${figureSeat !== null ? ' pile__slot--figure' : ''}`}
      style={
        {
          '--depth': depth,
          '--tilt': `${String(tilt)}deg`,
          ...(figureSeat !== null ? { '--figure-color': seatOf(figureSeat).color } : {}),
        } as React.CSSProperties
      }
      animate={controls}
    >
      <CardFace card={card} armed={armed} top={top} />
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* L'anneau                                                            */
/* ------------------------------------------------------------------ */

/**
 * Le contour de l'anneau, en pixels : un rectangle aux coins arrondis qui
 * épouse la boîte du tas, tracé depuis le milieu du bord haut, dans le sens
 * des aiguilles d'une montre.
 *
 * En pixels et non dans un repère étiré : un `pathLength` combiné à un trait
 * qui ne s'étire pas (`non-scaling-stroke`) donne des tirets faux dans
 * Chromium, et l'ancien cercle tirait sa hauteur de sa largeur — 1090 px de
 * diamètre en 1920, au-delà du bas de l'écran (audit table, § 2.1).
 */
export function ringPath(width: number, height: number, inset = 3, radius = 18): string {
  // Un trait de feutre autour du tas : coins très arrondis, à la main.
  const l = inset;
  const t = inset;
  const r = Math.max(l, width - inset);
  const b = Math.max(t, height - inset);
  const k = Math.max(0, Math.min(radius, (r - l) / 2, (b - t) / 2));
  const mid = (l + r) / 2;
  const f = (n: number): string => n.toFixed(1);
  return [
    `M${f(mid)} ${f(t)}`,
    `H${f(r - k)} Q${f(r)} ${f(t)} ${f(r)} ${f(t + k)}`,
    `V${f(b - k)} Q${f(r)} ${f(b)} ${f(r - k)} ${f(b)}`,
    `H${f(l + k)} Q${f(l)} ${f(b)} ${f(l)} ${f(b - k)}`,
    `V${f(t + k)} Q${f(l)} ${f(t)} ${f(l + k)} ${f(t)}`,
    'Z',
  ].join(' ');
}

/**
 * `tap-ring` — la seule horloge visible du jeu.
 *
 * Au-dessus des cartes (`--z-ring`), à la taille du tas. Il se vide en
 * `requestAnimationFrame` contre l'échéance, en écrivant directement dans le
 * SVG : pas un rendu React par image pendant la fenêtre, le moment où la main
 * doit partir sans attendre personne.
 *
 * Aucun compte à rebours numérique : des chiffres qui défilent en plein champ
 * de vision sont du bruit mobile là où l'œil doit rester libre. Il vire à
 * l'ambre sur les 400 derniers millisecondes, et se referme en 90 ms quand la
 * fenêtre expire sans personne (R22) — ce non-évènement doit se voir.
 */
export function TapRing({
  visible,
  deadline,
  durationMs,
  offset,
  locked,
}: {
  visible: boolean;
  deadline: number | null;
  durationMs: number | null;
  offset: number | null;
  locked: boolean;
}) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className={`tap-ring${locked ? ' tap-ring--locked' : ''}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: RING_CLOSE_MS / 1000 }}
          aria-hidden="true"
        >
          <RingSvg deadline={deadline} durationMs={durationMs} offset={offset} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function RingSvg({
  deadline,
  durationMs,
  offset,
}: {
  deadline: number | null;
  durationMs: number | null;
  offset: number | null;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const headRef = useRef<SVGPathElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  // La taille du tas, lue et suivie : le tracé est en pixels.
  useLayoutEffect(() => {
    const node = svgRef.current;
    if (node === null) return;
    const read = (): void => {
      const box = node.getBoundingClientRect();
      setSize((old) =>
        old !== null && Math.abs(old.w - box.width) < 1 && Math.abs(old.h - box.height) < 1
          ? old
          : { w: box.width, h: box.height },
      );
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const node = headRef.current;
    if (node === null) return;
    let frame = 0;
    const step = (): void => {
      const ratio = elapsedRatio(deadline, durationMs, offset, Date.now());
      const left = durationMs === null ? 0 : durationMs * (1 - ratio);
      // La part écoulée disparaît depuis la tête : ce qui reste du trait est
      // exactement le temps qui reste.
      node.style.strokeDashoffset = String(-ratio);
      node.classList.toggle('tap-ring__head--urgent', left <= RING_URGENT_MS);
      if (ratio < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [deadline, durationMs, offset, size]);

  const d = size === null ? '' : ringPath(size.w, size.h, 6, Math.min(size.w, size.h) * 0.32);
  return (
    <svg
      ref={svgRef}
      className="tap-ring__svg"
      width="100%"
      height="100%"
      viewBox={size === null ? undefined : `0 0 ${String(size.w)} ${String(size.h)}`}
    >
      {size !== null && (
        <>
          <path className="tap-ring__track" d={d} />
          <path ref={headRef} className="tap-ring__head" d={d} pathLength={1} strokeDasharray="1 1" />
        </>
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Le geste et le vol                                                  */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Autour du tas                                                       */
/* ------------------------------------------------------------------ */

/** Le nombre de cartes au tas, sous l'éventail, en chiffres qui se lisent de loin. */
function PileCount({ count }: { count: number }) {
  return (
    <p className="pile-count" aria-hidden="true">
      <span className="pile-count__value tnum">
        <CountRoll value={count} />
      </span>
      <span className="pile-count__unit">{count === 1 ? 'carte au tas' : 'cartes au tas'}</span>
    </p>
  );
}

/**
 * L'épaisseur des cartes enfouies, en une seule ombre composée : une tranche
 * de papier par carte (au plus 24), décalée vers le bas à gauche. Une ombre
 * plutôt que 24 éléments : rien de plus à animer quand le tas bouge.
 */
export function depthShadow(buried: number): string {
  // Une tranche par paire de cartes, jusqu'à quatorze : le tas monte.
  const layers = Math.min(Math.ceil(buried / 2), 14);
  const parts: string[] = [];
  for (let k = 1; k <= layers; k++) {
    const x = (-k * 0.8).toFixed(1);
    const y = (k * 1.6).toFixed(1);
    parts.push(`${x}px ${y}px 0 0 ${k % 2 === 0 ? 'var(--depth-edge)' : 'var(--depth-line)'}`);
  }
  parts.push(`${(-layers * 0.8 - 8).toFixed(1)}px ${(layers * 1.6 + 12).toFixed(1)}px 20px -6px rgb(30 30 25 / 0.42)`);
  return parts.join(', ');
}

/** `burn-stack-grow` — le cimetière prend une carte, en dos désaturé. */
function BurnedStack({ count }: { count: number }) {
  if (count === 0) return null;
  const shown = Math.min(count, MAX_BURNED);
  return (
    <div className="burned" aria-hidden="true">
      {Array.from({ length: shown }, (_, index) => {
        // Une carte brûlée n'est pas rangée : elle tombe par terre. Chacune
        // part un peu plus de travers que la précédente, et le tas penche du
        // même côté — c'est ce qui le distingue d'une réserve.
        const tilt = -8 - index * 3;
        return (
          <motion.div
            key={index}
            className="burned__card"
            style={
              { '--i': index, '--corner-tilt': `${String(tilt)}deg` } as React.CSSProperties
            }
            initial={{ y: -12, opacity: 0, rotate: 0 }}
            animate={{ y: 0, opacity: 1, rotate: tilt }}
            transition={{ duration: 0.2 }}
          >
            <CardBack muted />
          </motion.div>
        );
      })}
      <span className="burned__count">
        <span className="tnum">{count}</span> brûlée{count > 1 ? 's' : ''}
      </span>
    </div>
  );
}

/**
 * `defi-open` — le cartouche du défi, au-dessus du tas.
 *
 * Un rectangle et un mot (« DÉFI · ROI »), pas un disque : le disque « A » de
 * l'As avait la forme de la pastille « A » du siège de Tom (audit table,
 * § 1.6 et constat 18). Les pastilles d'essai suivent, à la couleur de celui
 * qui doit répondre — c'est son état à lui, et son siège le porte aussi.
 * Quatre pour un As, trois pour un Roi, deux pour une Dame, une pour un Valet
 * (R15) ; une s'éteint à chaque carte non-figure.
 */
function DefiMark({ defi }: { defi: StageDefi }) {
  const rank = defi.rank;
  const left = defi.triesLeft;
  const identity = seatOf(defi.seat);
  const total = Math.max(left, triesFor(rank));

  return (
    <div
      className="defi"
      role="presentation"
      style={{ '--seat-color': identity.color } as React.CSSProperties}
    >
      <span className="defi__label">
        Défi <span className="defi__rank">{rankName(rank)}</span>
      </span>
      <span className="defi__pips">
        {Array.from({ length: total }, (_, index) => {
          const spent = index >= left;
          return (
            <motion.span
              key={index}
              className={`defi__pip${spent ? ' defi__pip--spent' : ''}`}
              initial={{ scale: 0.4, opacity: 0 }}
              // Un essai raté : le plot tombe sur le côté et reste là, couché.
              animate={
                spent
                  ? { scale: 0.9, opacity: 0.5, rotate: 74, x: 6, y: 5 }
                  : { scale: 1, opacity: 1, rotate: 0, x: 0, y: 0 }
              }
              transition={{ ...SPRING.badge, delay: (index * 40) / 1000 }}
            >
              <Plot />
            </motion.span>
          );
        })}
      </span>
    </div>
  );
}

/** La position de la dernière carte d'un rang dans le tas, ou −1. */
function lastIndexOfRank(pile: readonly Card[], rank: Rank): number {
  for (let i = pile.length - 1; i >= 0; i--) {
    const card = pile[i];
    if (card !== undefined && rankOf(card) === rank) return i;
  }
  return -1;
}

/**
 * Sous le tas : la consigne, en grand. `TAPEZ !` et `ATTENDEZ` n'ont ni la
 * même forme, ni la même couleur, ni la même taille — et la raison de la
 * claque (« PAIRE », « SANDWICH ») s'écrit à côté, aussi gros. La ligne a sa
 * hauteur réservée : seuls le texte et la couleur changent, rien ne bouge.
 */
function PileCall({ view, stage, seat }: { view: GameView; stage: Stage; seat: number }) {
  const call = centerCall(view, stage.armed, stage.armedLabel, seat);
  return (
    <p className={`stage__caption call call--${call.variant}`} aria-hidden="true">
      {call.variant !== 'over' && <span className="call__word">{call.word}</span>}
      {call.reason !== null && <span className="call__reason">{call.reason}</span>}
    </p>
  );
}
