/**
 * Scénario de bout en bout sur le canal natif, et sonde d'endurance.
 *
 * Il vérifie ce que les tests unitaires ne peuvent pas : qu'un vrai client
 * parle bien au serveur à travers le nouveau transport — accusés compris, et
 * surtout l'accusé du tap, qui porte l'écart au gagnant et le temps
 * d'arbitrage retenu. Dans un jeu où l'on frappe l'écran, c'est le seul chiffre
 * que le joueur voit de sa propre latence.
 *
 * Sa raison d'être, ensuite : **tenir plus de trois cents secondes**. C'est le
 * plafond d'une invocation de fonction, et donc celui d'une connexion qui vit
 * dedans. Une partie coupée net à cinq minutes était le défaut à corriger ; une
 * sonde qui s'arrête à quatre minutes ne prouve rien du tout.
 *
 * Sans adresse, elle monte le serveur Node local ; avec, elle éprouve un
 * serveur déjà debout — un Durable Object local ou déployé :
 *
 *     BATAILLOTOM_CHANNEL_URL=ws://127.0.0.1:8787/ws npx tsx src/smoke-ws.ts
 *     BATAILLOTOM_ENDURANCE_S=360 npx tsx src/smoke-ws.ts
 */

import { WebSocket } from 'ws';

import {
  Channel,
  CHANNEL_PATH,
  channelUrlFrom,
  type ChannelAck,
  type SocketLike,
} from '@bataillotom/engine';

import { createBataillotomServer } from './server.js';

function fail(message: string): never {
  console.error(`ÉCHEC : ${message}`);
  process.exit(1);
}

function adapt(url: string): SocketLike {
  const socket = new WebSocket(url);
  const like: SocketLike = {
    send: (data) => socket.send(data),
    close: () => socket.close(),
    onopen: null,
    onclose: null,
    onmessage: null,
    onerror: null,
  };
  socket.onopen = () => like.onopen?.();
  socket.onclose = () => like.onclose?.();
  socket.onerror = () => like.onerror?.();
  socket.onmessage = (event: { data: unknown }) => {
    like.onmessage?.({ data: String(event.data) });
  };
  return like;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** Durée de la veille, en secondes. Au-delà de 300 par défaut, et c'est le but. */
const ENDURANCE_S = Number(process.env.BATAILLOTOM_ENDURANCE_S ?? 330);

/** Le plafond qu'on cherche à dépasser. */
const FUNCTION_CEILING_S = 300;

interface RoomState {
  code: string;
  seat: number;
  seats: { occupied: boolean; isBot: boolean; name: string }[];
  view: { phase: string } | null;
}

async function main(): Promise<void> {
  const external = process.env.BATAILLOTOM_CHANNEL_URL;
  let server: ReturnType<typeof createBataillotomServer> | null = null;
  let url: string;

  if (external !== undefined && external.length > 0) {
    // Le chemin est le nôtre, quoi qu'on nous donne : c'est la garde qui
    // manquait le jour où un réglage a écrasé celui de Socket.IO.
    url = channelUrlFrom(external);
  } else {
    process.env.BATAILLOTOM_NATIVE_CHANNEL = '1';
    server = createBataillotomServer();
    await new Promise<void>((resolve) => server?.listen(0, resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') fail('port introuvable');
    url = `ws://127.0.0.1:${String(address.port)}${CHANNEL_PATH}`;
  }
  console.log(`Serveur visé : ${url}`);

  const channel = new Channel(() => adapt(url));

  let lastState: RoomState | null = null;
  let events = 0;
  let coupures = 0;
  let reprises = 0;
  /** Ce qu'il faut pour retrouver son siège après une coupure. */
  let seat: { code: string; token: string } | null = null;

  channel.on('room:state', ((payload: RoomState) => {
    lastState = payload;
  }) as never);
  channel.on('game:event', (() => {
    events += 1;
  }) as never);
  channel.on('disconnect', (() => {
    coupures += 1;
  }) as never);

  // Une reconnexion donne une nouvelle identité de connexion : sans re-join,
  // le siège reste gardé mais plus rien n'arrive, et la sonde deviendrait
  // sourde sans s'en apercevoir. C'est exactement ce que fait le vrai client.
  channel.on('connect', (() => {
    const held = seat;
    if (held === null) return;
    void channel
      .request<ChannelAck>('room:join', {
        roomCode: held.code,
        name: 'Sentinelle',
        token: held.token,
      })
      .then(() => {
        reprises += 1;
        console.log(`  ↻ siège repris après coupure`);
      })
      .catch((error: Error) => {
        console.error(`  ↻ reprise refusée : ${error.message}`);
      });
  }) as never);

  const openedAt = Date.now();
  while (!channel.connected) {
    if (Date.now() - openedAt > 10_000) fail('le canal ne s’ouvre pas');
    await wait(25);
  }
  console.log('Canal ouvert');

  // ── la table ─────────────────────────────────────────────────────────

  const created = await channel.request<
    ChannelAck & { code: string; seat: number; token: string }
  >('room:join', { roomCode: '', name: 'Sentinelle' });
  if (!created.ok) fail('la table n’a pas été créée');
  seat = { code: created.code, token: created.token };
  console.log(`Table ${created.code} créée, siège ${String(created.seat)}`);

  const bot = await channel.request<ChannelAck & { seat: number }>('room:add-bot', {
    level: 'correct',
  });
  if (!bot.ok) fail('le robot a été refusé');
  console.log(`Robot installé au siège ${String(bot.seat)}`);

  // Refus attendu : une table inconnue doit se plaindre, et son motif doit
  // traverser le canal intact.
  const refus = await channel
    .request('room:join', { roomCode: 'ZZZZ', name: 'Sentinelle' })
    .then(
      () => null,
      (error: Error) => error.message,
    );
  if (refus === null) fail('rejoindre « ZZZZ » aurait dû être refusé');
  console.log(`Refus transmis : « ${refus} »`);

  // ── la partie ────────────────────────────────────────────────────────

  channel.notify('room:ready', { ready: true });
  await wait(1_500);

  const opening = lastState as RoomState | null;
  if (opening === null) fail('aucun état de table reçu');
  const occupied = opening.seats.filter((s) => s.occupied);
  if (occupied.length !== 2) fail(`la table devrait compter deux sièges, elle en a ${String(occupied.length)}`);
  if (opening.view === null) fail('aucune vue de partie reçue');
  console.log(`Partie lancée à 2 (1 joueur, 1 robot), phase « ${opening.view.phase} »`);

  // Le tap, par son chemin court : rappel nu, sans promesse.
  const tapped = await new Promise<ChannelAck | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), 5_000);
    channel.ask('game:slap', {}, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
  });
  if (tapped === null) fail('le tap n’a reçu aucun accusé');
  if (!tapped.ok) fail(`le tap a été refusé : ${tapped.error}`);
  console.log(
    `Tap accusé — retard ${String(tapped.retard ?? 'n/a')} ms, arbitrage retenu ${String(tapped.waitedMs ?? 'n/a')} ms`,
  );

  channel.notify('game:pose', {});

  // ── l'endurance ──────────────────────────────────────────────────────

  console.log(
    `\nVeille de ${String(ENDURANCE_S)} s (le plafond d'une fonction est ${String(FUNCTION_CEILING_S)} s)…`,
  );
  const start = Date.now();
  let lastReport = 0;
  /** Dernier instant où la partie a donné signe de vie. */
  let lastEventAt = Date.now();
  let seenEvents = events;
  /** Plus longue période sans le moindre évènement, en millisecondes. */
  let longestSilence = 0;

  while ((Date.now() - start) / 1000 < ENDURANCE_S) {
    await wait(1_000);
    const now = Date.now();
    const elapsed = now - start;

    if (events > seenEvents) {
      seenEvents = events;
      longestSilence = Math.max(longestSilence, now - lastEventAt);
      lastEventAt = now;
    }

    if (elapsed - lastReport >= 30_000) {
      lastReport = elapsed;
      console.log(
        `  ${seconds(elapsed)} — connecté : ${String(channel.connected)}, ` +
          `évènements : ${String(events)}, coupures : ${String(coupures)}`,
      );
    }

    // Un canal ouvert mais muet n'a rien réglé : une partie qui ne bouge plus
    // est aussi morte qu'une connexion coupée, et bien plus sournoise.
    if (now - lastEventAt > 120_000) {
      fail(
        `plus aucun évènement depuis ${seconds(now - lastEventAt)} à ${seconds(elapsed)} — ` +
          `la partie est muette`,
      );
    }
  }

  const held = Date.now() - start;
  longestSilence = Math.max(longestSilence, Date.now() - lastEventAt);

  // ── la preuve ────────────────────────────────────────────────────────

  if (!channel.connected) fail(`canal fermé à l'arrivée, après ${seconds(held)}`);
  // Une coupure qui se rattrape n'est pas la coupure qu'on corrigeait : c'est
  // le plafond de durée qu'on chasse, pas le moindre soubresaut de réseau. En
  // revanche une coupure dont on ne revient pas est un échec.
  if (coupures > reprises) {
    fail(`${String(coupures)} coupure(s) pour ${String(reprises)} reprise(s) : siège perdu`);
  }
  if (held / 1000 <= FUNCTION_CEILING_S) {
    fail(`veille trop courte (${seconds(held)}) : elle ne prouve rien`);
  }

  // Le canal doit encore SERVIR, pas seulement être ouvert : une socket vivante
  // qui ne répond plus à une demande n'a rien réglé.
  const after = await channel
    .request<ChannelAck>('room:remove-bot', { seat: 9 })
    .then(
      () => 'accepté',
      (error: Error) => error.message,
    );
  console.log(`\nDemande après ${seconds(held)} : « ${after} » — le canal répond toujours`);

  console.log(
    `Tenu ${seconds(held)}, contre ${String(FUNCTION_CEILING_S)} s en fonction — ` +
      `${String(coupures)} coupure(s), ${String(reprises)} reprise(s).`,
  );
  console.log(
    `Évènements reçus pendant la veille : ${String(events)} ` +
      `(plus long silence : ${seconds(longestSilence)})`,
  );

  channel.close();
  server?.close();
  console.log('Tout est vert.');
  process.exit(0);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
