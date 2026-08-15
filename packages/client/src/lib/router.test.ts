import { describe, expect, it } from 'vitest';

import { invitationLink, parseRoute, tableHash } from './router.js';

describe('routage par fragment', () => {
  it('reconnaît une table', () => {
    expect(parseRoute('#/t/ABCD')).toEqual({ name: 'table', code: 'ABCD' });
  });

  it('normalise le code en majuscules', () => {
    expect(parseRoute('#/t/abcd')).toEqual({ name: 'table', code: 'ABCD' });
  });

  // Mieux vaut laisser le serveur refuser un code inexistant que faire croire
  // à un lien cassé sur un caractère mal recopié.
  it('accepte les chiffres à la lecture', () => {
    expect(parseRoute('#/t/AB12')).toEqual({ name: 'table', code: 'AB12' });
  });

  it('renvoie l’accueil sur tout le reste', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('#/t/ABC')).toEqual({ name: 'home' });
    expect(parseRoute('#/t/ABCDE')).toEqual({ name: 'home' });
    expect(parseRoute('#/table/ABCD')).toEqual({ name: 'home' });
  });

  it('fabrique un fragment stable', () => {
    expect(tableHash('abcd')).toBe('#/t/ABCD');
  });

  /**
   * Le chemin critique : je gagne, je colle un lien, trois personnes cliquent.
   * Il passait par un code de quatre lettres épelé à l'oral.
   */
  it('fabrique un lien d’invitation complet', () => {
    expect(invitationLink('ztcj', 'https://bataillotom.tombp.fr')).toBe(
      'https://bataillotom.tombp.fr/#/t/ZTCJ',
    );
  });

  it('ne double pas la barre de fin', () => {
    expect(invitationLink('ZTCJ', 'http://localhost:5175/')).toBe(
      'http://localhost:5175/#/t/ZTCJ',
    );
  });
});
