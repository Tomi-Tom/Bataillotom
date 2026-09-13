/**
 * Le magasin, sur les deux points qui ont changé de source de vérité.
 *
 * Nommer un siège se déduisait autrefois de ce que l'onglet savait : mon nom,
 * et les robots que j'avais ouverts moi-même. Un joueur arrivé par le lien
 * d'invitation restait « Joueur 3 » pour tout le monde. Le serveur publie
 * désormais l'occupation, pseudo compris.
 *
 * Et la reprise de siège : « ai-je une place » n'est pas « ma place est-elle
 * encore reconnue par cette connexion ». Les confondre coûtait la partie.
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { nameOfSeat, shouldResumeSeat, useStore, type StoreState } from './store.js';

function seatInfo(seat: number, over: Partial<{ name: string; isBot: boolean }> = {}) {
  return {
    seat,
    name: '',
    occupied: true,
    ready: false,
    connected: true,
    isBot: false,
    standIn: false,
    disconnectedUntil: null,
    ...over,
  };
}

function stateWith(seats: ReturnType<typeof seatInfo>[], mine: number, myName = ''): StoreState {
  return { ...useStore.getState(), seats, seat: mine, myName };
}

describe('nameOfSeat', () => {
  it('rend le pseudo publié par le serveur', () => {
    const state = stateWith([seatInfo(0, { name: 'Tom' }), seatInfo(1, { name: 'Léa' })], 0);
    expect(nameOfSeat(state, 1)).toBe('Léa');
  });

  it('me nomme moi-même, sans dépendre du serveur', () => {
    const state = stateWith([seatInfo(0, { name: 'Tom' })], 0, 'Tom');
    expect(nameOfSeat(state, 0)).toBe('Tom');
  });

  it('dit « Vous » quand je n’ai pas donné de nom', () => {
    expect(nameOfSeat(stateWith([seatInfo(0)], 0), 0)).toBe('Vous');
  });

  it('nomme un robot anonyme par son siège', () => {
    const state = stateWith([seatInfo(0), seatInfo(1, { isBot: true })], 0);
    expect(nameOfSeat(state, 1)).toBe('Robot 2');
  });

  it('retombe sur le numéro pour un siège que le serveur n’a pas encore décrit', () => {
    expect(nameOfSeat(stateWith([seatInfo(0)], 0), 4)).toBe('Joueur 5');
  });
});

/* ------------------------------------------------------------------ */
/* La reprise de siège                                                 */
/* ------------------------------------------------------------------ */

/** Le cas nominal : assis, en ligne, sur un lien de table, pseudo connu. */
function seated(over: Partial<Parameters<typeof shouldResumeSeat>[0]> = {}) {
  return { connected: true, seatLive: true, code: 'ABCD', name: 'Tom', ...over };
}

describe('shouldResumeSeat', () => {
  it('redemande la place quand la connexion revient sans elle', () => {
    // LE bug : `seat` restait renseigné, le garde en concluait « déjà assis »
    // et ne redemandait rien. Table figée, puis un robot prenait la main.
    expect(shouldResumeSeat(seated({ seatLive: false }))).toBe(true);
  });

  it('ne redemande rien tant que la place est tenue', () => {
    expect(shouldResumeSeat(seated())).toBe(false);
  });

  it('ne demande rien hors ligne : il n’y a personne à qui parler', () => {
    expect(shouldResumeSeat(seated({ connected: false, seatLive: false }))).toBe(false);
  });

  it('ne demande rien hors d’un lien de table', () => {
    expect(shouldResumeSeat(seated({ seatLive: false, code: '' }))).toBe(false);
  });

  it('n’invente pas de pseudo : sans nom, on laisse l’accueil décider', () => {
    expect(shouldResumeSeat(seated({ seatLive: false, name: '' }))).toBe(false);
  });
});

describe('la tenue du siège au fil de la connexion', () => {
  beforeEach(() => {
    useStore.getState().reset();
    useStore.getState().setConnected(true);
  });

  it('est déclarée quand le serveur confirme la place', () => {
    useStore.getState().setSeat(2, 'ABCD');
    expect(useStore.getState().seatLive).toBe(true);
    expect(useStore.getState().seat).toBe(2);
  });

  it('se défait à la coupure, mais garde le siège à l’écran', () => {
    useStore.getState().setSeat(2, 'ABCD');
    useStore.getState().setConnected(false);
    const state = useStore.getState();
    // La place n'est plus reconnue par le serveur…
    expect(state.seatLive).toBe(false);
    // …mais la table reste dessinée : un soubresaut de réseau ne doit pas
    // renvoyer le joueur à l'accueil.
    expect(state.seat).toBe(2);
    expect(state.roomCode).toBe('ABCD');
  });

  it('boucle le cycle : coupure puis retour valent une reprise à tenter', () => {
    const store = useStore.getState();
    store.setSeat(2, 'ABCD');
    store.setConnected(false);
    store.setConnected(true);
    const { connected, seatLive } = useStore.getState();
    expect(shouldResumeSeat({ connected, seatLive, code: 'ABCD', name: 'Tom' })).toBe(true);
  });

  it('est rendue quand on quitte la table volontairement', () => {
    useStore.getState().setSeat(2, 'ABCD');
    useStore.getState().reset();
    const state = useStore.getState();
    expect(state.seatLive).toBe(false);
    expect(state.seat).toBe(null);
    expect(state.roomCode).toBe(null);
  });
});

/**
 * La secousse sert d'abord la victoire (geste 3).
 *
 * L'écran ne tremblait que sur un faux tap : le seul moment où le jeu secouait
 * la table était une punition. Rafler un tas — le geste que tout le jeu
 * cherche — ne produisait rien de physique. La secousse se donne donc aux
 * deux, et la victoire la reçoit en premier.
 */
describe('la secousse (geste 3)', () => {
  beforeEach(() => {
    useStore.getState().reset();
    useStore.setState({ seat: 0 });
  });

  it('secoue l’écran sur un tas gagné, pas seulement sur un faux tap', () => {
    const before = useStore.getState().shakeKey;
    useStore.getState().playBeat({
      event: { type: 'pile-won', winner: 0, count: 4, trigger: 'paire' } as never,
      patch: {},
      hold: 0,
    });
    expect(useStore.getState().shakeKey).toBe(before + 1);
  });

  it('ne secoue pas quand c’est le voisin qui rafle', () => {
    const before = useStore.getState().shakeKey;
    useStore.getState().playBeat({
      event: { type: 'pile-won', winner: 1, count: 4, trigger: 'paire' } as never,
      patch: {},
      hold: 0,
    });
    expect(useStore.getState().shakeKey).toBe(before);
  });
});
