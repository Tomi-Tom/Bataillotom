// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { CLE, creerQualite } from './controleur.js';
import { estimer } from './estimation.js';
import { descendre, monter } from './paliers.js';
import { centile, frequence, Surveillance, verdictSonde } from './sonde.js';

describe('paliers', () => {
  it('descend et monte sans sortir des bornes', () => {
    expect(descendre('haut')).toBe('moyen');
    expect(descendre('bas')).toBe('bas');
    expect(monter('moyen')).toBe('haut');
    expect(monter('haut')).toBe('haut');
  });
});

describe('estimation a priori', () => {
  it('reconnaît un rendu logiciel et l’absence de WebGL', () => {
    expect(estimer({ gpu: 'Google SwiftShader' })).toBe('bas');
    expect(estimer({ gpu: 'llvmpipe (LLVM 15)' })).toBe('bas');
    expect(estimer({ gpu: 'aucun' })).toBe('bas');
  });
  it('range un appareil modeste au palier moyen', () => {
    expect(estimer({ coeurs: 4, gpu: 'Mali-G57' })).toBe('moyen');
    expect(estimer({ coeurs: 8, memoire: 4 })).toBe('moyen');
    expect(estimer({ coeurs: 8, petitEcranTactile: true })).toBe('moyen');
    expect(estimer({ coeurs: 8, economieDonnees: true })).toBe('moyen');
  });
  it('ne prend pas un signal absent pour un signal bas', () => {
    // Firefox et Safari : ni mémoire ni GPU lisible.
    expect(estimer({ coeurs: 8 })).toBe('haut');
    expect(estimer({})).toBe('haut');
    expect(estimer({ coeurs: 2 })).toBe('bas');
  });
});

describe('sonde de démarrage', () => {
  const serie = (n: number, ms: number) => Array.from({ length: n }, () => ms);

  it('calcule un centile par rang', () => {
    expect(centile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
    expect(centile([], 0.9)).toBe(0);
  });

  it('reconnaît 60, 90 et 120 Hz', () => {
    expect(frequence(serie(60, 16.7))).toBe(60);
    expect(frequence(serie(60, 11.1))).toBe(90);
    expect(frequence(serie(60, 8.33))).toBe(120);
    // Quelques images perdues ne trompent pas la médiane.
    expect(frequence([...serie(50, 8.33), ...serie(10, 16.7)])).toBe(120);
  });

  it('garde le palier quand tout passe dans le budget', () => {
    expect(verdictSonde(serie(90, 16.7), 60, 'haut')).toBe('haut');
    // Un écran à 120 Hz tenu à 60 images par seconde n'est pas en difficulté.
    expect(verdictSonde(serie(90, 16.7), 120, 'haut')).toBe('haut');
  });

  it('descend d’un palier au-delà de 1,25 budget, de deux au-delà de 1,8', () => {
    expect(verdictSonde(serie(90, 24), 60, 'haut')).toBe('moyen');
    expect(verdictSonde(serie(90, 33), 60, 'haut')).toBe('bas');
  });

  it('ignore la mise en route et les pauses longues', () => {
    const d = [...serie(10, 300), ...serie(80, 16.7), 250, 400];
    expect(verdictSonde(d, 60, 'haut')).toBe('haut');
  });
});

describe('surveillance en cours de partie', () => {
  const nourrir = (s: Surveillance, n: number, ms: number, bas = true, haut = true) => {
    const decisions = [];
    for (let i = 0; i < n; i++) {
      const d = s.image(ms, bas, haut);
      if (d) decisions.push(d);
    }
    return decisions;
  };

  it('descend après deux fenêtres lentes de suite (p90 > 20 ms), pas après une seule', () => {
    const s = new Surveillance();
    expect(nourrir(s, 120, 25)).toEqual([]);
    expect(nourrir(s, 120, 25)).toEqual(['descendre']);
  });

  it('une fenêtre correcte entre deux lentes remet le compte à zéro', () => {
    const s = new Surveillance();
    nourrir(s, 120, 25);
    nourrir(s, 120, 15);
    expect(nourrir(s, 120, 25)).toEqual([]);
  });

  it('ne remonte qu’une fois par session, après dix secondes fluides', () => {
    const s = new Surveillance();
    expect(nourrir(s, 120 * 4, 8)).toEqual([]);
    expect(nourrir(s, 120, 8)).toEqual(['monter']);
    expect(nourrir(s, 120 * 20, 8)).toEqual([]);
  });

  it('ne compte ni les onglets cachés ni les pauses de plus de 100 ms', () => {
    const s = new Surveillance();
    expect(nourrir(s, 1000, 250)).toEqual([]);
  });

  it('ne descend pas sous le palier bas', () => {
    const s = new Surveillance();
    expect(nourrir(s, 240, 30, false, true)).toEqual([]);
  });
});

/** Une horloge d'images factice : on la fait avancer à la main. */
function horloge() {
  let t = 0;
  let file: Array<(t: number) => void> = [];
  const minuteurs: Array<{ fn: () => void; at: number }> = [];
  return {
    image: (cb: (t: number) => void) => {
      file.push(cb);
      return file.length;
    },
    annulerImage: () => {
      file = [];
    },
    minuteur: (fn: () => void, ms: number) => minuteurs.push({ fn, at: t + ms }),
    avancer(n: number, ms: number) {
      for (let i = 0; i < n; i++) {
        t += ms;
        for (const m of minuteurs.splice(0).filter((x) => x.at <= t || true)) m.fn();
        const f = file;
        file = [];
        for (const cb of f) cb(t);
      }
    },
  };
}

function memoire(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    m,
  };
}

describe('contrôleur', () => {
  const base = () => {
    const racine = document.createElement('div');
    const h = horloge();
    const stockage = memoire();
    return { racine, h, stockage };
  };

  it('publie le palier estimé et le mouvement sur la racine', () => {
    const { racine, stockage } = base();
    creerQualite({ racine, stockage, signaux: () => ({ coeurs: 4 }), mouvementReduit: () => ({ matches: true }) });
    expect(racine.dataset.palier).toBe('moyen');
    expect(racine.dataset.mouvement).toBe('reduit');
  });

  it('le mouvement réduit ne touche pas au palier', () => {
    const { racine, stockage } = base();
    creerQualite({ racine, stockage, signaux: () => ({ coeurs: 16 }), mouvementReduit: () => ({ matches: true }) });
    expect(racine.dataset.palier).toBe('haut');
    expect(racine.dataset.mouvement).toBe('reduit');
  });

  it('la sonde descend d’un palier sur une machine lente', () => {
    const { racine, h, stockage } = base();
    const q = creerQualite({ racine, stockage, ...h, signaux: () => ({ coeurs: 16 }), mouvementReduit: () => null, delaiSondeMs: 0 });
    q.demarrer();
    h.avancer(95, 25);
    expect(q.etat().palier).toBe('moyen');
    expect(q.etat().source).toBe('sonde');
    expect(q.etat().hz).toBe(60);
    expect(JSON.parse(stockage.m.get(CLE)!)).toMatchObject({ tier: 'moyen', forced: false });
  });

  it('attend un moment calme pour changer de palier', () => {
    const { racine, h, stockage } = base();
    let calme = false;
    const q = creerQualite({ racine, stockage, ...h, signaux: () => ({ coeurs: 16 }), mouvementReduit: () => null, delaiSondeMs: 0, estCalme: () => calme });
    q.demarrer();
    h.avancer(95, 25);
    expect(q.etat().palier).toBe('haut');
    calme = true;
    h.avancer(2, 25);
    expect(q.etat().palier).toBe('moyen');
  });

  it('le choix du joueur prime, s’applique tout de suite et se retient', () => {
    const { racine, h, stockage } = base();
    const q = creerQualite({ racine, stockage, ...h, signaux: () => ({ coeurs: 16 }), mouvementReduit: () => null, delaiSondeMs: 0 });
    q.choisir('bas');
    expect(racine.dataset.palier).toBe('bas');
    q.demarrer();
    h.avancer(400, 8);
    expect(q.etat().palier).toBe('bas');
    expect(JSON.parse(stockage.m.get(CLE)!)).toMatchObject({ tier: 'bas', forced: true });

    const autre = creerQualite({ racine, stockage, signaux: () => ({ coeurs: 16 }), mouvementReduit: () => null });
    expect(autre.etat()).toMatchObject({ palier: 'bas', choix: 'bas' });
  });

  it('reprend le palier mesuré la dernière fois sur le même navigateur', () => {
    const { racine } = base();
    const stockage = memoire({ [CLE]: JSON.stringify({ tier: 'moyen', forced: false, at: Date.now(), ua: 'X' }) });
    const q = creerQualite({ racine, stockage, agent: 'X', signaux: () => ({ coeurs: 16 }), mouvementReduit: () => null });
    expect(q.etat()).toMatchObject({ palier: 'moyen', choix: 'auto', source: 'memoire' });
  });
});
