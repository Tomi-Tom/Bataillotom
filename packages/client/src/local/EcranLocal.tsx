/**
 * Plusieurs joueurs, un seul téléphone, posé à plat au milieu.
 *
 * Le tas est au centre, chacun a son camp devant lui, tourné vers lui. Tout se
 * joue ici : le moteur, l'arbitre (`arbitre.ts`), la sauvegarde (`partie.ts`).
 * Aucun serveur n'est appelé, l'écran marche en mode avion.
 *
 * Le récit passe par la même file et le même magasin que le jeu en ligne : les
 * cartes volent, le gant s'abat et les sons partent exactement pareil.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { BoutonSon } from '@tombp/arcade';
import { DEFAULT_OPTIONS, displayHold, viewFor, type RoomOptions } from '@bataillotom/engine';

import { haptic } from '../anim/haptics.js';
import { geste, victoire } from '../audio/bruitages.js';
import { Claque } from '../components/Claque.js';
import { FlightLayer } from '../components/FlightLayer.js';
import { Signature } from '../components/Signature.js';
import { display } from '../lib/display.js';
import type { Box } from '../lib/flight.js';
import { useRetour } from '../lib/retour.js';
import { goHome } from '../lib/router.js';
import { useStore } from '../lib/store.js';
import { mortSubiteLabel } from '../lib/table.js';
import { Sifflet } from '../vestiaire/objets.js';
import { creerArbitre, type Arbitre, type Horloge, type VerdictLocal } from './arbitre.js';
import { placeDe, useCadre } from './cadre.js';
import { Camp, motDuCamp } from './Camp.js';
import { useEcranEveille } from './eveil.js';
import { Mains, type MainsRef } from './Mains.js';
import { lirePartie, nouvellePartie, oublierPartie, partieEnCours, sauverPartie, type Bilan, type PartieLocale } from './partie.js';
import { ReglagesLocaux } from './ReglagesLocaux.js';
import { TasLocal } from './TasLocal.js';

export function EcranLocal() {
  const [partie, setPartie] = useState(lirePartie);
  const [options, setOptions] = useState<RoomOptions>(DEFAULT_OPTIONS);

  if (partie === null) {
    return (
      <div className="zinc local-accueil">
        <main className="planchette local-accueil__feuille">
          <span className="planchette__pince" aria-hidden="true" />
          <button type="button" className="lien-poche local-accueil__retour" onClick={goHome}>
            ← Accueil
          </button>
          <h1 className="home__title">Un seul téléphone</h1>
          <p className="feuille-poche__intro">
            Posez-le à plat au milieu de la table. Chacun a son camp : votre paquet pose, le reste de votre camp tape.
          </p>
          <ReglagesLocaux options={options} setOptions={setOptions} onJouer={() => setPartie(lirePartie())} />
        </main>
      </div>
    );
  }
  return (
    <Terrain
      key={partie.etat.seed}
      depart={partie}
      onRevanche={(finie) => {
        const suite = nouvellePartie(finie.prenoms, finie.etat.options, Math.floor(Math.random() * 2 ** 32));
        sauverPartie(suite);
        setPartie(suite);
      }}
      onChanger={() => {
        // Une partie en cours reste proposée : on ne perd rien en se trompant de bouton.
        if (partieEnCours() === null) oublierPartie();
        setPartie(null);
      }}
    />
  );
}

const horloge: Horloge = {
  maintenant: () => performance.now(),
  apres(ms, faire) {
    const id = setTimeout(faire, Math.max(0, ms));
    return () => clearTimeout(id);
  },
};

/** Combien de temps un verdict reste lisible dans un camp. */
const VERDICT_MS = 1300;
const COMPTE_PAS_MS = 550;

type Temps = 'pret' | 'compte' | 'joue' | 'pause' | 'fin';

function Terrain({
  depart,
  onRevanche,
  onChanger,
}: {
  depart: PartieLocale;
  onRevanche: (finie: PartieLocale) => void;
  onChanger: () => void;
}) {
  const joueurs = depart.etat.playerCount;
  const [temps, setTemps] = useState<Temps>(
    depart.etat.phase === 'over' ? 'fin' : depart.etat.actionCount === 0 ? 'pret' : 'pause',
  );
  const [verdicts, setVerdicts] = useState<Record<number, { id: number; v: VerdictLocal }>>({});
  const [bilans, setBilans] = useState<readonly Bilan[]>(depart.bilans);
  const partie = useRef(depart);
  const arbitre = useRef<Arbitre | null>(null);

  const view = useStore((state) => state.view);
  const stage = useStore((state) => state.stage);
  const deadline = useStore((state) => state.deadline);
  const cadre = useCadre();
  const nom = useCallback((s: number) => partie.current.prenoms[s] ?? '', []);

  useEcranEveille(temps === 'joue' || temps === 'compte');

  /* --- L'arbitre, et ce qu'il raconte --- */
  useEffect(() => {
    let numero = 0;
    const minuteries = new Set<ReturnType<typeof setTimeout>>();
    const plusTard = (ms: number, faire: () => void): void => {
      const id = setTimeout(() => {
        minuteries.delete(id);
        faire();
      }, ms);
      minuteries.add(id);
    };
    const garder = (suite: Partial<PartieLocale>): void => {
      partie.current = { ...partie.current, ...suite };
      sauverPartie(partie.current);
    };
    const noter = (seat: number, changer: (b: Bilan) => Bilan): void => {
      const suite = partie.current.bilans.map((b, i) => (i === seat ? changer(b) : b));
      garder({ bilans: suite });
      setBilans(suite);
    };
    const minutage = (fenetreMs: number | null) => {
      const maintenant = Date.now();
      return {
        serverNow: maintenant,
        deadline: fenetreMs === null ? null : { kind: 'tap' as const, at: maintenant + fenetreMs, durationMs: fenetreMs },
      };
    };

    const a = creerArbitre(partie.current.etat, horloge, {
      pas({ etat, events, beats, fenetreMs }) {
        const vue = viewFor(etat, -1);
        const quand = minutage(fenetreMs);
        if (events.length === 0) display.settle(vue, quand);
        events.forEach((event, i) => display.push({ event, view: vue, beat: beats[i], ...quand }));
        garder({ etat });
        for (const event of events) {
          if (event.type === 'pile-won') noter(event.winner, (b) => ({ ...b, tas: b.tas + 1 }));
          else if (event.type === 'false-slap') noter(event.seat, (b) => ({ ...b, faux: b.faux + 1 }));
        }
        if (etat.phase === 'over') {
          plusTard(displayHold(events), () => {
            setTemps('fin');
            victoire(true);
          });
        }
      },
      verdict(seat, v) {
        const id = (numero += 1);
        setVerdicts((avant) => ({ ...avant, [seat]: { id, v } }));
        plusTard(VERDICT_MS, () =>
          setVerdicts((avant) => {
            if (avant[seat]?.id !== id) return avant;
            const { [seat]: _, ...reste } = avant;
            return reste;
          }),
        );
        if (v.genre === 'gagne' && v.reaction !== null) {
          const ms = v.reaction;
          noter(seat, (b) => ({ ...b, meilleur: b.meilleur === null ? ms : Math.min(b.meilleur, ms) }));
        }
      },
      reprise(etat, fenetreMs) {
        display.settle(viewFor(etat, -1), minutage(fenetreMs));
      },
    });
    arbitre.current = a;

    display.clear();
    useStore.setState({
      seat: null,
      seats: partie.current.prenoms.map((name, seat) => ({
        seat,
        name,
        occupied: true,
        ready: true,
        connected: true,
        isBot: false,
        standIn: false,
        disconnectedUntil: null,
      })),
    });
    display.settle(viewFor(partie.current.etat, -1), minutage(null));

    return () => {
      a.pause();
      for (const id of minuteries) clearTimeout(id);
      arbitre.current = null;
      display.clear();
      useStore.getState().reset();
    };
  }, []);

  /* --- La pause et le coup d'envoi --- */
  const pauser = useCallback(() => {
    arbitre.current?.pause();
    setTemps((t) => (t === 'joue' || t === 'compte' ? 'pause' : t));
  }, []);
  useRetour(temps === 'joue' || temps === 'compte', pauser);

  useEffect(() => {
    const cache = (): void => {
      if (document.visibilityState === 'hidden') pauser();
    };
    document.addEventListener('visibilitychange', cache);
    return () => document.removeEventListener('visibilitychange', cache);
  }, [pauser]);

  const [compte, setCompte] = useState(3);
  useEffect(() => {
    if (temps !== 'compte') return;
    if (compte === 0) {
      arbitre.current?.reprendre();
      setTemps('joue');
      return;
    }
    const id = setTimeout(() => setCompte((n) => n - 1), COMPTE_PAS_MS);
    return () => clearTimeout(id);
  }, [temps, compte]);
  const envoyer = (): void => {
    setCompte(3);
    setTemps('compte');
  };

  /* --- Où sont les paquets et le tas, pour les cartes en vol --- */
  const racine = useRef<HTMLDivElement | null>(null);
  const mains = useRef<MainsRef>(null);
  const paquets = useRef(new Map<number, HTMLElement>());
  const tas = useRef<HTMLDivElement | null>(null);
  const noeudDuPaquet = useCallback((s: number) => paquets.current.get(s) ?? null, []);
  const boiteDuPaquet = useCallback((s: number): Box | null => paquets.current.get(s)?.getBoundingClientRect() ?? null, []);
  // Couché, le tas est tourné : on garde sa taille debout, autour du même centre.
  const boiteDuTas = useCallback((): Box | null => {
    const node = tas.current;
    if (node === null) return null;
    const r = node.getBoundingClientRect();
    const [width, height] = [node.offsetWidth, node.offsetHeight];
    return { left: r.left + (r.width - width) / 2, top: r.top + (r.height - height) / 2, width, height };
  }, []);
  const boiteDesBrulees = useCallback(() => document.querySelector('.local__compte')?.getBoundingClientRect() ?? null, []);
  const enregistrer = useMemo(
    () =>
      Array.from({ length: joueurs }, (_, s) => (node: HTMLElement | null) => {
        if (node === null) paquets.current.delete(s);
        else paquets.current.set(s, node);
      }),
    [joueurs],
  );

  const frapper = (seat: number, angle: number, event: React.PointerEvent): void => {
    if (temps !== 'joue') return;
    // L'arbitre d'abord ; le gant et le bruit ensuite.
    arbitre.current?.frapper(seat, event.timeStamp > 0 ? event.timeStamp : performance.now());
    mains.current?.poser(seat, event.clientX, event.clientY, angle);
    geste();
    haptic('tap');
  };

  if (view === null) return <div className="local" />;

  const cartesAuTas = stage.pile.length;
  const preavis = mortSubiteLabel(view);
  const legende = (
    <>
      <b className="tnum">{cartesAuTas}</b> {cartesAuTas === 1 ? 'carte' : 'cartes'}
      {stage.burnedCount > 0 && (
        <span>
          +{stage.burnedCount} brûlée{stage.burnedCount > 1 ? 's' : ''}
        </span>
      )}
    </>
  );

  return (
    <div ref={racine} className={`local${cadre.angle === 0 ? '' : ' local--couche'}`}>
      <h1 className="sr-only">Bataillotom, sur un seul téléphone</h1>
      <div
        className={`local__terrain local__terrain--${String(joueurs)}`}
        style={
          {
            width: cadre.largeur,
            height: cadre.hauteur,
            transform: `translate(-50%, -50%) rotate(${String(cadre.angle)}deg)`,
            '--l': `${String(cadre.largeur / 100)}px`,
            '--h': `${String(cadre.hauteur / 100)}px`,
          } as React.CSSProperties
        }
      >
        {Array.from({ length: joueurs }, (_, seat) => {
          const { zone, enFace } = placeDe(seat, joueurs);
          const angle = cadre.angle + (enFace ? 180 : 0);
          const peut =
            temps === 'joue' &&
            (view.phase === 'pose' || view.phase === 'defi') &&
            view.turn === seat &&
            (view.handCounts[seat] ?? 0) > 0;
          return (
            <Camp
              key={seat}
              seat={seat}
              zone={zone}
              enFace={enFace}
              angle={angle}
              nom={nom(seat)}
              compte={stage.handCounts[seat] ?? view.handCounts[seat] ?? 0}
              brule={stage.burn?.seat === seat ? stage.burn.key : 0}
              peut={peut}
              mot={motDuCamp(view, stage, seat, nom, verdicts[seat]?.v ?? null)}
              onPose={() => arbitre.current?.poser(seat)}
              onFrappe={(event) => frapper(seat, angle, event)}
              paquet={enregistrer[seat]!}
            />
          );
        })}

        {/* La ligne médiane n'est à personne : un doigt dessus ne fait taper aucun camp. */}
        <span className="local__ligne" aria-hidden="true" />
        {joueurs > 2 && <span className="local__ligne local__ligne--droite" aria-hidden="true" />}
        <span className="local__rond" aria-hidden="true" />

        <TasLocal
          stage={stage}
          deadline={deadline}
          angle={cadre.angle}
          boiteDuCamp={boiteDuPaquet}
          noeud={(node) => {
            tas.current = node;
          }}
        />
        <p className="local__compte" aria-hidden="true">
          {legende}
        </p>
        <p className="local__compte local__compte--face" aria-hidden="true">
          {legende}
        </p>
        {preavis !== null && (
          <>
            <p className="local__preavis">{preavis}</p>
            <p className="local__preavis local__preavis--face" aria-hidden="true">
              {preavis}
            </p>
          </>
        )}

        <button type="button" className="local__sifflet" aria-label="Pause" onClick={pauser}>
          <Sifflet />
        </button>

        {temps === 'compte' && (
          <div className="local__decompte" role="status">
            <span key={compte}>{compte === 0 ? '' : compte}</span>
          </div>
        )}

        {(temps === 'pret' || temps === 'pause' || temps === 'fin') && (
          <div className="local__voile">
            {temps === 'fin' ? (
              <Resultat
                partie={{ ...partie.current, bilans }}
                nom={nom}
                onRevanche={() => onRevanche(partie.current)}
                onChanger={onChanger}
              />
            ) : (
              <section className="planchette local__panneau" role="dialog" aria-label={temps === 'pret' ? 'Avant le match' : 'Pause'}>
                <h2 className="planchette__titre">{temps === 'pret' ? 'Téléphone à plat' : 'Arrêt de jeu'}</h2>
                <ul className="local__consignes">
                  <li>
                    <b>Votre paquet pose</b> : lancez la carte vers le tas.
                  </li>
                  <li>
                    <b>Le reste de votre camp tape</b> : dès qu’une paire sort.
                  </li>
                </ul>
                <button type="button" className="bouton-poche" onClick={envoyer}>
                  {temps === 'pret' ? 'Coup d’envoi' : 'Reprendre'}
                </button>
                <div className="local__sorties">
                  <button type="button" className="lien-poche" onClick={onChanger}>
                    {temps === 'pret' ? 'Changer les joueurs' : 'Nouvelle partie'}
                  </button>
                  <button type="button" className="lien-poche" onClick={goHome}>
                    Accueil
                  </button>
                  <span className="sound">
                    <BoutonSon />
                  </span>
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      <Mains joueurs={joueurs} ref={mains} />
      <Claque seatRect={boiteDuPaquet} pileRect={boiteDuTas} tableRef={racine} />
      <FlightLayer
        stage={stage}
        seatRect={boiteDuPaquet}
        seatNode={noeudDuPaquet}
        pileRect={boiteDuTas}
        burnedRect={boiteDesBrulees}
      />
    </div>
  );
}

/** Le score final : le vainqueur en grand, puis ce que chacun a fait de ses mains. */
function Resultat({
  partie,
  nom,
  onRevanche,
  onChanger,
}: {
  partie: PartieLocale;
  nom: (seat: number) => string;
  onRevanche: () => void;
  onChanger: () => void;
}) {
  const vainqueur = partie.etat.winner ?? 0;
  const temps = partie.bilans.flatMap((b, seat) => (b.meilleur === null ? [] : [{ seat, ms: b.meilleur }]));
  const rapide = temps.sort((a, b) => a.ms - b.ms)[0];
  return (
    <section className="planchette local__panneau" role="dialog" aria-label="Fin de partie">
      <h2 className="local__vainqueur">{nom(vainqueur)}</h2>
      <p className="planchette__titre">rafle tout</p>
      <table className="local__feuille">
        <thead>
          <tr>
            <th scope="col">Joueur</th>
            <th scope="col">Tas</th>
            <th scope="col">Faux</th>
            <th scope="col">Réflexe</th>
          </tr>
        </thead>
        <tbody>
          {partie.bilans.map((b, seat) => (
            <tr key={seat} className={seat === vainqueur ? 'est-vainqueur' : undefined}>
              <th scope="row">{nom(seat)}</th>
              <td>{b.tas}</td>
              <td>{b.faux}</td>
              <td>{b.meilleur === null ? '—' : `${String(b.meilleur)} ms`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rapide !== undefined && (
        <p className="local__rapide">
          La main la plus rapide : {nom(rapide.seat)}, {rapide.ms} ms.
        </p>
      )}
      <button type="button" className="bouton-poche" onClick={onRevanche}>
        Revanche
      </button>
      <div className="local__sorties">
        <button type="button" className="lien-poche" onClick={onChanger}>
          Changer les joueurs
        </button>
        <button type="button" className="lien-poche" onClick={goHome}>
          Accueil
        </button>
      </div>
      <Signature />
    </section>
  );
}
