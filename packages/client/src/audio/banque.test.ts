import { describe, expect, it } from 'vitest';

import { ANTI_RAFALE_MS, creerBanque, type EntreeJournal } from './banque.js';
import { CATALOGUE, PRIORITAIRES } from './catalogue.js';
import { fauxChargeur, fauxContexte } from './fauxContexte.js';

/** Une banque branchée sur un faux contexte, une horloge et un hasard pilotés. */
function monter(options: { refuse?: (nom: string) => boolean; etat?: AudioContextState; ouvert?: boolean } = {}) {
  const faux = fauxContexte(options);
  const chargeur = fauxChargeur();
  const journal: EntreeJournal[] = [];
  const horloge = { t: 1000 };
  const hasard = { valeurs: [] as number[], defaut: 0.5 };
  let ouvert = options.ouvert ?? true;
  const banque = creerBanque({
    contexte: () => (ouvert ? faux.ctx : null),
    sortie: () => faux.sortie,
    charger: chargeur.charger,
    base: '/sounds/',
    maintenant: () => horloge.t,
    aleatoire: () => hasard.valeurs.shift() ?? hasard.defaut,
    differer: (travail) => travail(),
    journal: (e) => journal.push(e),
  });
  return { banque, faux, chargeur, journal, horloge, hasard, ouvrir: () => (ouvert = true) };
}

describe('la banque de sons', () => {
  it('ne charge rien tant que personne n’a touché l’écran', async () => {
    const m = monter({ ouvert: false });
    await m.banque.precharger();
    expect(m.chargeur.urls).toEqual([]);
    expect(m.banque.jouer('geste')).toBeNull();
  });

  it('charge le geste, la claque et la pose en premier, et jamais l’ambiance par défaut', async () => {
    const m = monter();
    await m.banque.precharger();
    const premiers = PRIORITAIRES.flatMap((moment) => CATALOGUE[moment].fichiers.map(([nom]) => `/sounds/${nom}.ogg`));
    expect(m.chargeur.urls.slice(0, premiers.length)).toEqual(premiers);
    expect(m.chargeur.urls.some((u) => u.includes('ambiance'))).toBe(false);
    expect(m.banque.etat().prets).toContain('victoire');
  });

  it('bascule une fois pour toutes sur l’AAC si l’Opus ne se décode pas', async () => {
    const m = monter({ refuse: (nom) => nom.endsWith('.ogg') });
    await m.banque.precharger();
    expect(m.banque.etat().format).toBe('m4a');
    // Le premier lot part en parallèle ; tout ce qui suit ne tente plus l'Opus.
    const lot = PRIORITAIRES.flatMap((moment) => CATALOGUE[moment].fichiers).length;
    const oggs = m.chargeur.urls.filter((u) => u.endsWith('.ogg'));
    expect(oggs.length).toBeLessThanOrEqual(lot);
    expect(m.chargeur.urls.filter((u) => u.includes('victoire'))).toEqual(['/sounds/victoire.m4a']);
    expect(m.banque.jouer('claque')).not.toBeNull();
  });

  it('se tait plutôt que de jouer en retard : fichier pas prêt, contexte endormi', async () => {
    const m = monter();
    expect(m.banque.jouer('claque')).toBeNull();
    const endormi = monter({ etat: 'suspended' });
    await endormi.banque.precharger();
    expect(endormi.banque.jouer('claque')).toBeNull();
  });

  it('joue tout de suite, sur le bus, en sautant le silence de tête', async () => {
    const m = monter();
    await m.banque.precharger();
    m.banque.jouer('geste');
    const source = m.faux.sources.at(-1)!;
    expect(source.demarre).toEqual([10, 0]);
    expect(m.faux.gains.at(-1)!.connecteA).toContain(m.faux.sortie);
    expect(m.journal.at(-1)).toMatchObject({ moment: 'geste', retard: 0, latenceMs: 25 });
  });

  it('programme une pose au contact de la carte, avec son panoramique', async () => {
    const m = monter();
    await m.banque.precharger();
    m.banque.jouer('pose', { pan: -0.45, retard: 0.13 });
    expect(m.faux.sources.at(-1)!.demarre![0]).toBeCloseTo(10.13);
    expect(m.faux.panoramiques.at(-1)!.pan.value).toBe(-0.45);
  });

  it('ne rejoue jamais deux fois de suite la même claque, sur cinq prises', async () => {
    const m = monter();
    await m.banque.precharger();
    const prises: string[] = [];
    for (let i = 0; i < 40; i += 1) {
      m.horloge.t += 500;
      m.hasard.valeurs = [((i * 7) % 10) / 10];
      prises.push(m.banque.jouer('claque')!);
    }
    for (let i = 1; i < prises.length; i += 1) expect(prises[i]).not.toBe(prises[i - 1]);
    expect(new Set(prises).size).toBe(5);
  });

  it('varie la hauteur de ±4 % au plus, et pas celle de la victoire', async () => {
    const m = monter();
    await m.banque.precharger();
    m.hasard.valeurs = [0, 0];
    m.banque.jouer('claque');
    expect(m.faux.sources.at(-1)!.playbackRate.value).toBeCloseTo(0.96);
    m.hasard.valeurs = [0.5, 0.999999];
    m.horloge.t += 100;
    m.banque.jouer('claque');
    expect(m.faux.sources.at(-1)!.playbackRate.value).toBeCloseTo(1.04);
    m.banque.jouer('victoire');
    expect(m.faux.sources.at(-1)!.playbackRate.value).toBe(1);
  });

  it('équilibre les niveaux : gain du manifeste, plus le réglage demandé', async () => {
    const m = monter();
    await m.banque.precharger();
    m.hasard.valeurs = [0, 0]; // une seule prise, aucune baisse aléatoire
    m.banque.jouer('victoire', { gainDb: -6 });
    expect(m.faux.gains.at(-1)!.gain.value).toBeCloseTo(10 ** ((2 - 6) / 20));
  });

  it('n’en fait pas une rafale : un même moment se tait sous 40 ms', async () => {
    const m = monter();
    await m.banque.precharger();
    expect(m.banque.jouer('pose')).not.toBeNull();
    m.horloge.t += ANTI_RAFALE_MS - 1;
    expect(m.banque.jouer('pose')).toBeNull();
    expect(m.banque.jouer('claque')).not.toBeNull();
    m.horloge.t += 2;
    expect(m.banque.jouer('pose')).not.toBeNull();
  });

  describe('l’ambiance', () => {
    it('ne se télécharge que si on l’allume, puis tourne en boucle sur ses 20 s exactes', async () => {
      const m = monter();
      await m.banque.precharger();
      m.banque.ambiance(true);
      await new Promise((r) => setTimeout(r, 0));
      expect(m.chargeur.urls.filter((u) => u.includes('ambiance'))).toEqual(['/sounds/ambiance.ogg']);
      const boucle = m.faux.sources.find((s) => s.loop)!;
      expect(boucle).toBeDefined();
      // 960 échantillons d'amorce enjambés, moins 2 ms de marge.
      expect(boucle.loopStart).toBeCloseTo(0.018, 3);
      expect(boucle.loopEnd - boucle.loopStart).toBeCloseTo(20, 5);
      expect(m.banque.etat().ambiance).toBe(true);
    });

    it('voulue avant le premier geste, elle démarre à la fin du chargement', async () => {
      const m = monter();
      m.banque.ambiance(true);
      expect(m.chargeur.urls).toEqual([]);
      await m.banque.precharger();
      expect(m.banque.etat().ambiance).toBe(true);
    });

    it('s’éteint en fondu, sans clic', async () => {
      const m = monter();
      await m.banque.precharger();
      m.banque.ambiance(true);
      await new Promise((r) => setTimeout(r, 0));
      const boucle = m.faux.sources.find((s) => s.loop)!;
      m.banque.ambiance(false);
      expect(m.faux.gains.some((g) => g.gain.cibles.some(([v]) => v === 0))).toBe(true);
      expect(boucle.arrete).toBeGreaterThan(10);
      expect(m.banque.etat().ambiance).toBe(false);
    });
  });
});
