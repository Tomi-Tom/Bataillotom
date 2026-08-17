/**
 * Identité locale : pseudo mémorisé, identifiant persistant, jetons de table.
 *
 * Le jeton ne sert qu'à reprendre sa propre place après un rechargement ou une
 * coupure, et il ne quitte jamais cette machine autrement que vers le serveur
 * qui l'a émis.
 *
 * La reprise de siège **existe des deux côtés du fil**. Le serveur ne libère
 * plus la place au `disconnect` : il la marque « absent », en garde l'état de
 * jeu intact, et la rend réclamable sur présentation du jeton pendant le délai
 * de grâce (`RECONNECT_GRACE_MS`, une minute) ; passé ce délai seulement, un
 * robot suppléant s'y assied pour que la table reparte. Ce module tient donc
 * le bout qui lui revient :
 *
 *  - le pseudo et un identifiant stable, pour ne pas redemander son nom ;
 *  - un jeton par table, rendu par `room:join` et représenté à la reprise :
 *    c'est la seule porte ouverte quand la partie a déjà commencé ;
 *  - le code de la dernière table, pour reproposer le lien.
 *
 * Le geste, lui, est déclenché par `App.tsx` — au chargement d'un lien
 * `#/t/CODE` comme au retour d'une coupure, qui sont le même cas. Un refus s'y
 * affiche au lieu de laisser l'écran muet.
 */

const NAME_KEY = 'bataillotom.name';
const PLAYER_KEY = 'bataillotom.playerId';
const TOKENS_KEY = 'bataillotom.tokens';
const SOUND_KEY = 'bataillotom.sound';
const BEST_KEY = 'bataillotom.bestReaction';

/** Longueur maximale d'un pseudo. Au-delà, un panneau de siège déborde. */
export const MAX_NAME_LENGTH = 14;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return parsed as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Navigation privée ou stockage plein : le jeu reste jouable, seules la
    // reprise de place et les préférences sont perdues.
  }
}

export function loadName(): string {
  const name = read<unknown>(NAME_KEY, '');
  return typeof name === 'string' ? name.slice(0, MAX_NAME_LENGTH) : '';
}

export function saveName(name: string): void {
  write(NAME_KEY, name.trim().slice(0, MAX_NAME_LENGTH));
}

/**
 * Identifiant stable de cette machine.
 *
 * Il ne participe **pas** à la reprise de siège : c'est le jeton propre à
 * chaque table qui reconnaît « le même joueur » à travers une connexion neuve,
 * et c'est le seul secret que le protocole transporte. Celui-ci reste une ancre
 * purement locale, fabriquée une fois et gardée.
 */
export function playerId(): string {
  const existing = read<unknown>(PLAYER_KEY, '');
  if (typeof existing === 'string' && existing.length > 0) return existing;
  const fresh =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `p${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}`;
  write(PLAYER_KEY, fresh);
  return fresh;
}

function loadTokens(): Record<string, string> {
  const all = read<unknown>(TOKENS_KEY, {});
  if (typeof all !== 'object' || all === null) return {};
  const out: Record<string, string> = {};
  for (const [code, token] of Object.entries(all)) {
    if (typeof token === 'string') out[code] = token;
  }
  return out;
}

export function loadToken(code: string): string | undefined {
  return loadTokens()[code.toUpperCase()];
}

export function saveToken(code: string, token: string): void {
  const all = loadTokens();
  all[code.toUpperCase()] = token;
  write(TOKENS_KEY, all);
}

/** Oublie une table qu'on vient de quitter volontairement. */
export function forgetToken(code: string): void {
  const all = loadTokens();
  delete all[code.toUpperCase()];
  write(TOKENS_KEY, all);
}

/**
 * Le son est coupé par défaut au premier chargement.
 *
 * Pas par prudence sonore : parce que la plupart des navigateurs refusent
 * l'audio avant un geste de l'utilisateur, et qu'un bouton « son » qui ne
 * produit rien au premier clic est pire qu'un bouton éteint.
 */
export function loadSound(): boolean {
  return read<unknown>(SOUND_KEY, false) === true;
}

export function saveSound(value: boolean): void {
  write(SOUND_KEY, value);
}

/** Meilleur temps de réaction gardé sur cette machine, en millisecondes. */
export function loadBestReaction(): number | null {
  const value = read<unknown>(BEST_KEY, null);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Retient un temps de réaction s'il bat le précédent. Rend le meilleur. */
export function recordReaction(ms: number): number {
  const best = loadBestReaction();
  if (!Number.isFinite(ms) || ms <= 0) return best ?? 0;
  if (best === null || ms < best) {
    write(BEST_KEY, Math.round(ms));
    return Math.round(ms);
  }
  return best;
}
