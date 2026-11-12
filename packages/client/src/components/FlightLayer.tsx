/**
 * La couche de vol : toute carte qui voyage entre le tas et une place.
 *
 * Une couche à part, fixée sur tout l'écran, au calque `--z-flight` : rien ne
 * la recouvre, ni les places ni ma bande, et le tas n'a plus à porter des
 * cartes qui sortent de sa boîte. C'est aussi un gain de rendu : des cartes
 * qui ne bougent qu'en `transform`, sans ombre portée, sur leur propre couche.
 *
 * Deux vols :
 *
 * - le **ramassage** (`pile-won`) : les cartes qu'on voyait partent en paquet
 *   vers le gagnant, en éventail d'autant plus ouvert que le tas est gros, en
 *   un temps qui croît avec lui (`pileWonMs`, 260 à 520 ms). Au-delà de dix
 *   cartes, le tas se tasse avant de partir. À l'arrivée, le siège rebondit et
 *   s'éclaire à sa couleur. Avant, 2 cartes et 21 partaient pareil, en une
 *   dalle bleue de 520×738 px (audit table, § 3) ;
 * - la **brûlée** d'un faux tap : la carte part du siège du fautif vers les
 *   brûlées. Avant, la fausse claque d'un adversaire était invisible (§ 2.4).
 */

import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

import { pileWonMs, type Card } from '@bataillotom/engine';

import {
  BURN_FLIGHT_MS,
  CAPTURE_BIG_CRUSH_MS,
  CAPTURE_BIG_FROM,
  CAPTURE_END_SCALE,
  CAPTURE_FAN_MAX_DEG,
  CAPTURE_MAX_BACKS,
  CAPTURE_STAGGER_MS,
  SEAT_CATCH_MS,
  prefersReducedMotion,
  seatOf,
} from '../anim/tokens.js';
import { between, type Box } from '../lib/flight.js';
import type { Stage } from '../lib/queue.js';
import { CardBack, CardFace } from './CardFace.js';

interface CaptureFlight {
  kind: 'capture';
  key: number;
  winner: number;
  count: number;
  cards: readonly Card[];
  from: Box;
  dx: number;
  dy: number;
  cardW: number;
  cardH: number;
}

interface BurnFlight {
  kind: 'burn';
  key: number;
  from: Box;
  dx: number;
  dy: number;
  cardW: number;
  cardH: number;
}

type Flight = CaptureFlight | BurnFlight;

interface FlightLayerProps {
  stage: Stage;
  /** La boîte d'un siège (ma bande pour mon siège). */
  seatRect: (seat: number) => Box | null;
  /** Le nœud d'un siège, pour qu'il accuse réception du tas. */
  seatNode: (seat: number) => HTMLElement | null;
  /** La boîte du tas. */
  pileRect: () => Box | null;
  /** La boîte du cimetière des brûlées, s'il existe déjà. */
  burnedRect: () => Box | null;
}

/** La taille d'une carte du tas, lue sur sa boîte (bourrage : 0,5 rem en haut et en bas). */
function cardSize(pile: Box): { w: number; h: number } {
  const h = Math.max(40, pile.height - 16);
  return { w: h / 1.42, h };
}

export function FlightLayer({ stage, seatRect, seatNode, pileRect, burnedRect }: FlightLayerProps) {
  const [flights, setFlights] = useState<Flight[]>([]);
  const seenCapture = useRef<number | null>(stage.capture?.key ?? null);
  const seenBurn = useRef<number | null>(stage.burn?.key ?? null);

  useEffect(() => {
    const capture = stage.capture;
    if (capture === null || capture.key === seenCapture.current) return;
    seenCapture.current = capture.key;
    const pile = pileRect();
    const seat = seatRect(capture.winner);
    if (pile === null || seat === null) return;
    const { w, h } = cardSize(pile);
    const d = between(pile, seat);
    setFlights((all) => [
      ...all,
      { kind: 'capture', key: capture.key, winner: capture.winner, count: capture.count, cards: capture.cards, from: pile, dx: d.x, dy: d.y, cardW: w, cardH: h },
    ]);
  }, [stage.capture, pileRect, seatRect]);

  useEffect(() => {
    const burn = stage.burn;
    if (burn === null || burn.key === seenBurn.current) return;
    seenBurn.current = burn.key;
    const seat = seatRect(burn.seat);
    const pile = pileRect();
    if (seat === null || pile === null) return;
    const target = burnedRect() ?? { left: pile.left - 60, top: pile.top + pile.height - 120, width: 60, height: 90 };
    const { w, h } = cardSize(pile);
    const d = between(seat, target);
    setFlights((all) => [...all, { kind: 'burn', key: burn.key, from: seat, dx: d.x, dy: d.y, cardW: w * 0.3, cardH: h * 0.3 }]);
  }, [stage.burn, pileRect, seatRect, burnedRect]);

  const done = (flight: Flight): void => {
    setFlights((all) => all.filter((f) => f !== flight));
    if (flight.kind === 'capture') catchAt(seatNode(flight.winner), flight.winner, flight.count);
  };

  return (
    <div className="flights" aria-hidden="true">
      {flights.map((flight) =>
        flight.kind === 'capture' ? (
          <CapturePack key={`c${String(flight.key)}`} flight={flight} onDone={() => done(flight)} />
        ) : (
          <BurnCard key={`b${String(flight.key)}`} flight={flight} onDone={() => done(flight)} />
        ),
      )}
    </div>
  );
}

/** Le siège accuse réception : un rebond, et une lueur à sa couleur. */
function catchAt(node: HTMLElement | null, seat: number, count: number): void {
  if (node === null || typeof node.animate !== 'function' || prefersReducedMotion()) return;
  const big = count >= CAPTURE_BIG_FROM;
  const color = seatOf(seat).color;
  node.animate(
    [
      { transform: 'scale(1)', boxShadow: `0 0 0 0 ${color}00` },
      { transform: `scale(${big ? 1.08 : 1.04})`, boxShadow: `0 0 ${big ? 34 : 20}px 2px ${color}` },
      { transform: 'scale(1)', boxShadow: `0 0 0 0 ${color}00` },
    ],
    { duration: SEAT_CATCH_MS * (big ? 1.4 : 1), easing: 'cubic-bezier(.3,1.6,.5,1)' },
  );
}

function CapturePack({ flight, onDone }: { flight: CaptureFlight; onDone: () => void }) {
  const reduced = prefersReducedMotion();
  const { count, cards, from, dx, dy, cardW, cardH } = flight;
  const big = count >= CAPTURE_BIG_FROM;
  const ms = pileWonMs(count);
  // Le paquet : les dos des cartes enfouies dessous (d'autant plus nombreux
  // que le tas est gros), les faces qu'on voyait dessus, à leur place.
  const backs = Math.min(Math.max(0, count - cards.length), CAPTURE_MAX_BACKS);
  const layers: { face: Card | null; fanX: number }[] = [
    ...Array.from({ length: backs }, () => ({ face: null, fanX: 0 })),
    ...cards.map((card, i) => ({ face: card, fanX: (i - (cards.length - 1) / 2) * 0.48 * cardW })),
  ];
  const spread = Math.min(CAPTURE_FAN_MAX_DEG, 3 + count * 0.6);
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;

  return (
    <div
      className="flight"
      style={{ left: cx, top: cy, '--card-w': `${String(cardW)}px`, '--card-h': `${String(cardH)}px` } as React.CSSProperties}
    >
      {layers.map((layer, index) => {
        const last = index === layers.length - 1;
        const angle = (index - (layers.length - 1) / 2) * (spread / Math.max(1, layers.length - 1)) * 2;
        return (
          <motion.div
            key={index}
            className="flight__card capture__card"
            style={{ width: cardW, height: cardH, marginLeft: -cardW / 2, marginTop: -cardH / 2 }}
            initial={{ x: layer.fanX, y: 0, rotate: 0, scale: 1, opacity: 1 }}
            animate={{
              x: big ? [layer.fanX, layer.fanX * 0.6, dx] : [layer.fanX, dx],
              y: big ? [0, 4, dy] : [0, dy],
              rotate: big ? [0, 0, angle] : [0, angle],
              scale: big ? [1, 0.94, CAPTURE_END_SCALE] : [1, CAPTURE_END_SCALE],
              // Opaques tout le trajet : à 90 %, les faces laissaient voir les
              // index de dessous, et le paquet avait l'air d'un fantôme.
              opacity: 1,
            }}
            transition={{
              duration: reduced ? 0.06 : (ms + (big ? CAPTURE_BIG_CRUSH_MS : 0)) / 1000,
              delay: reduced ? 0 : (index * CAPTURE_STAGGER_MS) / 1000 / Math.max(1, layers.length / 4),
              ease: [0.32, 0, 0.2, 1],
              times: big ? [0, CAPTURE_BIG_CRUSH_MS / (ms + CAPTURE_BIG_CRUSH_MS), 1] : undefined,
            }}
            onAnimationComplete={last ? onDone : undefined}
          >
            {layer.face === null ? <CardBack /> : <CardFace card={layer.face} />}
          </motion.div>
        );
      })}
    </div>
  );
}

function BurnCard({ flight, onDone }: { flight: BurnFlight; onDone: () => void }) {
  const { from, dx, dy, cardW, cardH } = flight;
  return (
    <div className="flight" style={{ left: from.left + from.width / 2, top: from.top + from.height / 2 }}>
      <motion.div
        className="flight__card flight__card--burn"
        style={{ width: cardW, height: cardH, marginLeft: -cardW / 2, marginTop: -cardH / 2 }}
        initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
        animate={{ x: dx, y: dy, rotate: -18, opacity: [1, 1, 0] }}
        transition={{ duration: prefersReducedMotion() ? 0.06 : BURN_FLIGHT_MS / 1000, ease: [0.4, 0, 0.6, 1] }}
        onAnimationComplete={onDone}
      >
        <CardBack muted />
      </motion.div>
    </div>
  );
}
