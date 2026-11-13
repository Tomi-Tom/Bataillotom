// @vitest-environment jsdom
/**
 * La table des calques z : un seul ordre, et personne pour le contourner.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { applyZTokens, Z } from './tokens.js';

const SRC = join(process.cwd(), 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx|css)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe('calques z', () => {
  it('suit l’ordre de la table, du feutre vers l’œil', () => {
    const ordre: (keyof typeof Z)[] = [
      'pileDepth',
      'pileEmpty',
      'pileCards',
      'defiMark',
      'ring',
      'wave',
      'stage',
      'seats',
      'mine',
      'claque',
      'flight',
      'sound',
      'over',
      'notices',
      'offline',
      'kicked',
    ];
    const valeurs = ordre.map((nom) => Z[nom]);
    expect([...valeurs].sort((a, b) => a - b)).toEqual(valeurs);
    expect(new Set(valeurs).size).toBe(valeurs.length);
    expect(Object.keys(Z).sort()).toEqual([...ordre].sort());
  });

  it('met l’anneau de la claque au-dessus des cartes (audit table, § 2.1)', () => {
    expect(Z.ring).toBeGreaterThan(Z.pileCards);
    expect(Z.defiMark).toBeGreaterThan(Z.pileCards);
  });

  it('publie chaque calque en variable CSS', () => {
    const racine = document.createElement('div');
    applyZTokens(racine);
    expect(racine.style.getPropertyValue('--z-ring')).toBe(String(Z.ring));
    expect(racine.style.getPropertyValue('--z-kicked')).toBe(String(Z.kicked));
  });

  it('n’écrit aucun z-index au jugé dans les composants ni les feuilles de style', () => {
    const fautes: string[] = [];
    for (const path of files(SRC)) {
      readFileSync(path, 'utf8')
        .split('\n')
        .forEach((ligne, i) => {
          const ou = `${path.replace(SRC, 'src')}:${String(i + 1)}`;
          if (/zIndex:\s*\d/.test(ligne)) fautes.push(`${ou} ${ligne.trim()}`);
          // Seule exception : l'ordre interne d'un petit composant (la lettre
          // d'une pastille au-dessus de son motif), signalé comme tel.
          if (/z-index:\s*-?\d/.test(ligne) && !ligne.includes('ordre interne')) {
            fautes.push(`${ou} ${ligne.trim()}`);
          }
        });
    }
    expect(fautes).toEqual([]);
  });
});
