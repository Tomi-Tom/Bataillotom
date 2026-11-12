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
  CARD_LAND_MS,
  CARD_TILT_MAX_DEG,
  CARD_TRAVEL_MS,
  CAPTURE_CRUSH_MS,
  CAPTURE_MAX_BACKS,
  CAPTURE_MS,
  CAPTURE_STAGGER_MS,
  PALM_MS,
  PILE_SETTLE_MS,
  RING_CLOSE_MS,
  SPRING,
  prefersReducedMotion,
  seatOf,
} from '../anim/tokens.js';
import { RING_URGENT_MS, elapsedRatio } from '../lib/clock.js';
import type { Stage, StageDefi } from '../lib/queue.js';
import { cardsWord, centerCall, rankName } from '../lib/table.js';
import { CardBack, CardFace } from './CardFace.js';

/** Cartes du tas montrées de face. Le sandwich et la suite en demandent 3. */
const FAN = 3;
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
  /** Change à chaque geste : relance l'onde de contact. */
  pressKey: number;
  /** Où se trouve un siège à l'écran, relativement au tas. */
  seatPoint: (seat: number) => Point | null;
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
  pressKey,
  seatPoint,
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

  const captureTarget = stage.capture === null ? null : seatPoint(stage.capture.winner);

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
  useEffect(() => {
    if (cards.length === 0) return;
    void settle.start({
      y: [0, 1, 0],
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

        {/* La tranche du tas : l'enjeu d'un tas de 14 n'est pas celui d'un tas de 2. */}
        <PileSlab count={cards.length} />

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

          <motion.div className="pile__fan" animate={settle}>
            {buried > 0 && (
              <div className="pile__buried" aria-hidden="true">
                {Array.from({ length: Math.min(buried, 5) }, (_, index) => (
                  <span key={index} className="pile__sliver" style={{ '--i': index } as React.CSSProperties} />
                ))}
              </div>
            )}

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
                  seatPoint={seatPoint}
                />
              );
            })}

            {cards.length === 0 && stage.capture === null && (
              <div className="pile__empty" aria-hidden="true">
                <span>tas vide</span>
              </div>
            )}
          </motion.div>

          {/* L'onde du geste : elle ne dit rien du résultat, elle dit « c'est parti ». */}
          <AnimatePresence>
            {pressKey > 0 && <PressWave key={pressKey} />}
          </AnimatePresence>

          {/* Le tas qui change de main. Un seul code, trois destinations. */}
          <AnimatePresence>
            {stage.capture !== null && (
              <CaptureFlight
                key={stage.capture.key}
                count={stage.capture.count}
                target={captureTarget}
                mine={stage.capture.winner === seat}
              />
            )}
          </AnimatePresence>

          {/* L'empreinte de la paume, sur son propre tas raflé seulement : la
              trace de la main qu'on vient d'abattre sur le comptoir. */}
          <AnimatePresence>
            {stage.capture !== null && stage.capture.winner === seat && (
              <motion.span
                key={stage.capture.key}
                className="palm"
                initial={{ opacity: 0.5, scale: 0.7 }}
                animate={{ opacity: 0, scale: 1.15 }}
                transition={{ duration: PALM_MS / 1000, ease: 'easeOut' }}
                aria-hidden="true"
              />
            )}
          </AnimatePresence>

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
function tiltOf(card: Card): number {
  let h = 0;
  for (const ch of card) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return Number(((((h % 100) / 100 - 0.5) * 2 * CARD_TILT_MAX_DEG).toFixed(2)));
}

function PileCard({
  card,
  armed,
  figureSeat,
  top,
  depth,
  dropping,
  fromSeat,
  seatPoint,
}: {
  card: Card;
  armed: boolean;
  /** Le siège qui a posé la figure du défi en cours, ou `null`. */
  figureSeat: number | null;
  top: boolean;
  depth: number;
  dropping: boolean;
  fromSeat: number | null;
  seatPoint: (seat: number) => Point | null;
}) {
  const reduced = prefersReducedMotion();
  const origin = fromSeat === null ? null : seatPoint(fromSeat);
  const tilt = tiltOf(card);

  // `card-drop` : la carte quitte la main de son poseur et se pose. La face est
  // à opacité 1 dès la première image — on DÉPLACE, on ne révèle pas. Un fondu
  // d'entrée de 150 ms, c'est 150 ms de réflexe volés à toute la table.
  const initial =
    dropping && origin !== null && !reduced
      ? { x: origin.x, y: origin.y, scale: 0.86, opacity: 1, rotate: tilt * 2.5 }
      : false;

  return (
    <motion.div
      className={`pile__slot${figureSeat !== null ? ' pile__slot--figure' : ''}`}
      style={
        {
          '--depth': depth,
          '--tilt': `${String(tilt)}deg`,
          ...(figureSeat !== null ? { '--figure-color': seatOf(figureSeat).color } : {}),
        } as React.CSSProperties
      }
      initial={initial}
      animate={{ x: 0, y: 0, scale: 1, opacity: 1, rotate: tilt }}
      // Une durée franche, pas un ressort : le ressort mettait 250 à 300 ms à
      // se poser — soit plus du double du temps annoncé, et bien plus que le
      // `hold` de la carte posée. Une carte qui court encore quand la suivante
      // arrive brouille le tas au pire moment. 70 ms de course, 40 d'amorti.
      transition={{
        duration: (CARD_TRAVEL_MS + CARD_LAND_MS) / 1000,
        ease: [0.22, 0.8, 0.24, 1],
      }}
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
function TapRing({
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

  const d = size === null ? '' : ringPath(size.w, size.h);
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

/** `tap-press` — onde circulaire, 220 ms, depuis le tas. */
function PressWave() {
  return (
    <motion.span
      className="press-wave"
      initial={{ scale: 0.2, opacity: 0.55 }}
      animate={{ scale: 1.35, opacity: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      aria-hidden="true"
    />
  );
}

/**
 * `pile-capture` — la masse file vers le siège gagnant.
 *
 * Six dos au maximum, décalés de 18 ms. La partie reprend DÈS le départ des
 * cartes : la main est rendue à 0 ms, pas à 340. Vingt à quarante fois par
 * partie, 300 ms coûtent douze secondes et donnent au jeu sa respiration —
 * 800 ms avec des confettis en coûteraient trente et deviendraient
 * insupportables au dixième tas.
 */
function CaptureFlight({
  count,
  target,
  mine,
}: {
  count: number;
  target: Point | null;
  mine: boolean;
}) {
  const backs = Math.min(count, CAPTURE_MAX_BACKS);
  const to = target ?? { x: 0, y: mine ? 220 : -220 };
  const reduced = prefersReducedMotion();

  return (
    <div className={`capture${mine ? ' capture--mine' : ''}`} aria-hidden="true">
      {Array.from({ length: backs }, (_, index) => {
        // Un tas qui change de main se déverse, il ne défile pas : les dos
        // s'ouvrent en éventail de part et d'autre du trajet. Le budget de
        // durée ne bouge pas d'une milliseconde — c'est la forme qui change,
        // pas le temps.
        const spread = (index - (backs - 1) / 2) * 6;
        return (
        <motion.div
          key={index}
          className="capture__card"
          style={{ '--fan-angle': `${String(spread)}deg` } as React.CSSProperties}
          initial={{ x: 0, y: 0, rotate: 0, scale: 1, opacity: 1 }}
          animate={{ x: to.x, y: to.y, rotate: spread, scale: 0.62, opacity: 0 }}
          transition={{
            duration: reduced ? 0.06 : (CAPTURE_CRUSH_MS + CAPTURE_MS) / 1000,
            delay: reduced ? 0 : (index * CAPTURE_STAGGER_MS) / 1000,
            ease: [0.32, 0, 0.2, 1],
          }}
        >
          <CardBack />
        </motion.div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Autour du tas                                                       */
/* ------------------------------------------------------------------ */

/** La hauteur du tas, en tranche épaisse. Pas un badge de 12 px. */
function PileSlab({ count }: { count: number }) {
  const layers = Math.min(count, 18);
  return (
    <div className="slab" aria-hidden="true">
      {Array.from({ length: layers }, (_, index) => (
        <span key={index} className="slab__layer" style={{ '--i': index } as React.CSSProperties} />
      ))}
    </div>
  );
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
      <span className="burned__count tnum">{count}</span>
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
              animate={{ scale: spent ? 0.55 : 1, opacity: spent ? 0.3 : 1 }}
              transition={{ ...SPRING.badge, delay: (index * 40) / 1000 }}
            />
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
      {call.variant === 'wait' && (
        <span className="call__info">
          {cardsWord(stage.pile.length)} au tas
          {stage.burnedCount > 0 ? ` · ${cardsWord(stage.burnedCount)} brûlée${stage.burnedCount > 1 ? 's' : ''}` : ''}
        </span>
      )}
    </p>
  );
}
