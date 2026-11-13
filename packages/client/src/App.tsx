/**
 * La racine : branchement du socket, choix de l'écran, messages.
 *
 * Tout ce qui vient du serveur passe par la file d'affichage et **par elle
 * seule**. C'est elle qui décide du rythme du récit — et qui, dans le même
 * mouvement, applique la vérité tout de suite. Un `game:event` appliqué
 * directement au magasin ferait réapparaître le bug d'origine : le tas gagné,
 * la paire qui l'a déclenché et le ramassage dans la même image.
 *
 * Trois choses vivent ici parce qu'elles sont des propriétés du client et non
 * d'un écran : l'unique région vive, les messages éphémères et le son.
 */

import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';

import type { Deadline, GameEvent, GameView, SeatInfo, TapVerdict as ServerVerdict } from '@bataillotom/engine';
import { BoutonSon, Rideau, useVolume } from '@tombp/arcade';

import { NOTICE_MS, SPRING } from './anim/tokens.js';
import { setSoundEnabled } from './anim/sound.js';
import { joinTable, noteFalseSlap } from './lib/actions.js';
import { seedFromQuery } from './lib/devSeed.js';
import { loadName } from './lib/identity.js';
import { display } from './lib/display.js';
import { timingOf, type EventPayload } from './lib/queue.js';
import { useRoute } from './lib/router.js';
import { socket } from './lib/socket.js';
import { shouldResumeSeat, useStore, type Notice } from './lib/store.js';
import { Home } from './screens/Home.js';
import { Lobby } from './screens/Lobby.js';
import { Table } from './screens/Table.js';
import { Menu } from './components/Menu.js';
import { Decor } from './decor/Decor.js';

export default function App() {
  const route = useRoute();
  const connected = useStore((state) => state.connected);
  const view = useStore((state) => state.view);
  const seat = useStore((state) => state.seat);
  const seatLive = useStore((state) => state.seatLive);
  const kickedReason = useStore((state) => state.kickedReason);

  const queue = display;

  const [epoch, setEpoch] = useState(0);

  /**
   * La graine d'audit, en développement seulement.
   *
   * Elle pose une table complète sans second joueur ni réseau, pour que
   * l'automate et les captures puissent mesurer l'écran qui compte. Le code
   * disparaît du bundle de production.
   */
  useEffect(() => {
    seedFromQuery(window.location.search);
  }, []);

  useEffect(() => {
    const store = useStore.getState();
    let serverVerdicts = false;
    let pendingClaque: Extract<GameEvent, { type: 'slap-resolved' }> | null = null;

    const onRoomState = (payload: {
      code: string;
      view: GameView;
      ready: boolean[];
      seats?: readonly SeatInfo[];
      seat?: number;
      serverNow?: number;
      deadline?: Deadline | null;
    }) => {
      // `room:state` porte l'état du salon et une vue de repos : elle n'a rien
      // à raconter, elle se pose directement.
      store.setReadyStates(payload.ready);
      if (payload.seats !== undefined) store.setSeats(payload.seats);
      // Le siège vient d'ici et non de l'accusé d'entrée : le serveur recale
      // les places au salon, donc quelqu'un qui part avant le début décale tout
      // le monde. Se fier au siège reçu à l'arrivée, c'est jouer la main d'un
      // autre.
      if (typeof payload.seat === 'number') store.setSeat(payload.seat, payload.code);
      else useStore.setState({ roomCode: payload.code });
      queue.settle(payload.view, timingOf(payload));
    };

    const onGameEvent = (payload: EventPayload & { serverNow?: number; deadline?: Deadline | null }) => {
      // Le seul chemin d'entrée du récit. `payload.event` était jeté : les
      // treize évènements du moteur n'existaient pas côté écran.
      const event = payload.event;
      if (event.type === 'false-slap') noteFalseSlap(event.seat);
      // Un ancien serveur ne diffuse pas `game:verdict` : le verdict public se
      // reconstruit alors des évènements, pour que toute la table le lise.
      if (!serverVerdicts) {
        if (event.type === 'slap-resolved') pendingClaque = event;
        else if (event.type === 'pile-won' && pendingClaque?.winner === event.winner) {
          const resolved = pendingClaque;
          pendingClaque = null;
          store.showTableVerdict({
            kind: 'claque',
            winner: event.winner,
            count: event.count,
            taps: resolved.retard
              .map((ecartMs, seat) => ({ seat, outcome: 'double' as const, reactionMs: 0, ecartMs }))
              .filter((tap) => tap.ecartMs > 0 && tap.seat !== event.winner)
              .sort((a, b) => a.ecartMs - b.ecartMs),
          });
        } else if (event.type === 'false-slap') {
          store.showTableVerdict({ kind: 'faux-tap', seat: event.seat, brule: true, elimine: false });
        }
      }
      queue.push(payload);
    };

    /** Le verdict officiel, diffusé à toute la table par le serveur. */
    const onVerdict = (payload: { verdict: ServerVerdict }) => {
      serverVerdicts = true;
      store.showTableVerdict(payload.verdict);
    };

    const onGameOver = (payload: { view: GameView; serverNow?: number; deadline?: Deadline | null }) => {
      queue.settle(payload.view, timingOf(payload));
    };

    const onRoomLeave = (payload: { seat: number }) => {
      // Le serveur libère le siège mais laisse la partie intacte : les cartes
      // du partant continuent d'être posées d'office par les minuteurs. On le
      // dit, faute de pouvoir l'empêcher d'ici.
      store.pushNotice(`Le joueur ${String(payload.seat + 1)} a quitté la table.`, 'error');
    };

    const onKicked = (payload: { reason: string }) => store.setKicked(payload.reason);

    const onConnect = () => {
      store.setConnected(true);
      setEpoch((value) => value + 1);
    };

    const onDisconnect = () => {
      store.setConnected(false);
      // Ce qui restait à jouer décrit un état qu'on ne peut plus confirmer : on
      // le jette plutôt que d'animer dans le vide.
      queue.clear();
    };

    socket.on('room:state', onRoomState);
    socket.on('game:event', onGameEvent);
    socket.on('game:verdict', onVerdict);
    socket.on('game:over', onGameOver);
    socket.on('room:leave', onRoomLeave);
    socket.on('kicked', onKicked);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    store.setConnected(socket.connected);

    return () => {
      socket.off('room:state', onRoomState);
      socket.off('game:event', onGameEvent);
      socket.off('game:verdict', onVerdict);
      socket.off('game:over', onGameOver);
      socket.off('room:leave', onRoomLeave);
      socket.off('kicked', onKicked);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [queue]);

  /**
   * Reprise automatique — au chargement d'un lien de table, et après coupure.
   *
   * Les deux cas sont le même geste, et c'est pour cela qu'ils partagent ce
   * code : dans les deux, le serveur ne sait plus que cette place est la
   * mienne, et seul un `room:join` muni du jeton le lui réapprend. Le garde
   * interroge donc `seatLive` — « le siège est-il tenu par la connexion en
   * cours ? » — et non `seat`, qui reste renseigné pendant toute la coupure
   * pour garder la table à l'écran. Les confondre laissait passer la
   * reconnexion sans rien redemander : la table restait figée et, au bout du
   * délai de grâce, un robot prenait la main du joueur.
   *
   * `epoch` est incrémenté à chaque `connect` : il redéclenche l'effet même
   * quand rien d'autre n'a bougé, par exemple deux coupures de suite.
   *
   * Le serveur refuse toujours si la partie a commencé sans nous et que le
   * jeton n'ouvre plus rien — et ce refus s'affiche.
   */
  const code = route.name === 'table' ? route.code : '';
  useEffect(() => {
    const name = loadName();
    if (!shouldResumeSeat({ connected, seatLive, code, name })) return;
    void joinTable(code, name);
  }, [connected, code, seatLive, epoch]);

  let screen: React.ReactNode;
  let screenKey: string;
  if (seat === null || view === null) {
    screen = <Home initialCode={code} />;
    screenKey = 'home';
  } else if (view.handCounts.length === 0) {
    screen = <Lobby view={view} seat={seat} />;
    screenKey = 'lobby';
  } else {
    screen = <Table view={view} seat={seat} />;
    screenKey = 'table';
  }

  /**
   * Le défilement revient en haut à chaque changement d'écran.
   *
   * Sans cela, quelqu'un qui avait déroulé les variantes de l'accueil arrivait
   * au salon en plein milieu de la page — l'écran change, la barre de
   * défilement non.
   */
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screenKey]);

  return (
    <div className="app">
      {/*
        L'arrivée depuis le hub, en miroir de son départ.

        Le hub finit sur l'écrasement du tube — l'écran se réduit à une ligne,
        puis à un point. On rouvre ce point ici, même durée et même courbe. Le
        rideau se retire seul au bout de 320 ms : il n'est monté qu'une fois,
        à la racine, parce que c'est l'arrivée dans le jeu qu'il raconte, pas
        le passage d'un écran à l'autre (ce dernier, c'est le fondu ci-dessous).
      */}
      <Rideau sens="ouverture" />

      {/* Le vestiaire : carrelage, tableau tactique, lumière. Monté une fois,
          sous tous les écrans : du salon à la table, il ne bouge pas. */}
      <Decor />

      {/*
        Les écrans se remplacent en fondu, jamais en coup sec. Le `mode="wait"`
        ferme le sortant avant d'ouvrir l'entrant : sans lui, deux écrans
        coexistent un instant et le feutre clignote. La transition est courte —
        200 ms — pour ne pas retarder la table, où chaque milliseconde compte.
      */}
      <AnimatePresence mode="wait">
        <motion.div
          key={screenKey}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="app__screen"
        >
          {screen}
        </motion.div>
      </AnimatePresence>

      <LiveRegion />
      <Notices />
      {/* Le bouton vient du paquet : en haut à droite, partout, toujours. */}
      <SoundToggle />
      <Menu atTable={seat !== null} />

      <AnimatePresence>
        {!connected && (
          <motion.p
            initial={{ y: -30 }}
            animate={{ y: 0 }}
            exit={{ y: -30 }}
            transition={SPRING.panel}
            className="offline"
            role="alert"
          >
            Liaison perdue — reconnexion en cours…
          </motion.p>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {kickedReason !== null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="kicked"
            role="alertdialog"
            aria-label="Vous avez été exclu"
          >
            <div className="kicked__card">
              <p className="kicked__title">Vous avez été exclu</p>
              <p className="kicked__reason">{kickedReason}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * L'unique région vive de l'application.
 *
 * Alimentée par la **file d'affichage**, jamais par le flux brut. C'est toute
 * la différence entre entendre « paire de dix — Bleu rafle six cartes — à vous
 * de poser » dans l'ordre où les choses arrivent à l'écran, et entendre les
 * trois phrases empilées au moment où le paquet arrive, avant que la première
 * carte ne se pose.
 *
 * Il n'y en a qu'une. Les bannières visibles et les messages d'erreur sont
 * `aria-hidden` : ils redisent ce qui est déjà annoncé ici, et deux régions
 * vives qui se répondent sont pires qu'aucune.
 */
function LiveRegion() {
  const live = useStore((state) => state.live);
  return (
    <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {live?.text ?? ''}
    </p>
  );
}

/**
 * Les messages éphémères, montés à la racine.
 *
 * Ils ne vivaient que dans la table : un code de room refusé n'affichait
 * strictement rien sur l'accueil. Et leur minuteur était réarmé à chaque
 * rendu, si bien qu'en partie — où les évènements arrivent toutes les
 * quelques centaines de millisecondes — il n'atteignait jamais son terme et le
 * message restait collé à l'écran. Ici, le rappel est stable.
 */
function Notices() {
  const notices = useStore((state) => state.notices);
  return (
    <div className="notices" aria-hidden="true">
      <AnimatePresence initial={false}>
        {notices.map((notice) => (
          <NoticeCard key={notice.id} notice={notice} />
        ))}
      </AnimatePresence>
    </div>
  );
}

function NoticeCard({ notice }: { notice: Notice }) {
  useEffect(() => {
    // Le rappel ne dépend que de l'identifiant : il ne se recrée pas à chaque
    // évènement de jeu, donc le minuteur va au bout.
    const timer = setTimeout(() => useStore.getState().dismissNotice(notice.id), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice.id]);

  return (
    <motion.p
      layout
      initial={{ y: 12, opacity: 0, scale: 0.97 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: 6, opacity: 0, scale: 0.97 }}
      transition={SPRING.badge}
      className={`notice notice--${notice.tone}`}
    >
      {notice.message}
    </motion.p>
  );
}

/**
 * Le son de l'application, branché sur le réglage de la collection.
 *
 * Le jeu portait sa propre clé — `bataillotom.sound`, un booléen — et son
 * propre bouton : couper le son ici ne coupait rien ailleurs, et revenir du
 * hub rallumait ce qu'on venait d'éteindre. Le bouton vient désormais du
 * paquet commun. Il est **autonome** : il lit et écrit `tombp.volume`, et il
 * pose lui-même l'amorce audio sur le premier geste de l'utilisateur.
 *
 * Il ne reste au jeu qu'une chose à faire : faire suivre ses propres
 * bruitages synthétisés, qui vivent sur leur propre contexte audio.
 * `volume > 0` est la seule question qu'ils sachent poser — zéro veut dire
 * coupé, c'est la convention du paquet.
 */
function SoundToggle() {
  const { volume } = useVolume();

  useEffect(() => {
    setSoundEnabled(volume > 0);
  }, [volume]);

  // La classe ne fait que placer : le paquet tient la taille (44 px), la
  // forme et l'état coupé, et c'est ce qui rend le bouton identique aux onze
  // autres jeux.
  return <BoutonSon className="sound" />;
}
