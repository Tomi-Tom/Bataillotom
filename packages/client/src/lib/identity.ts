/**
 * Identité locale : pseudo mémorisé, identifiant persistant, jetons de table.
 *
 * Le jeton ne sert qu'à reprendre sa propre place après un rechargement ou une
 * coupure, et il ne quitte jamais cette machine autrement que vers le serveur
 * qui l'a émis.
 *
 * ATTENTION — état de la reprise de siège. Le serveur de Bataillotom indexe
 * les sièges par `socket.id` et les libère au `disconnect` ; `joinRoom` refuse
 * toute entrée dès que `room.state !== null` (« Partie déjà commencée »). Un
 * F5 en pleine partie est donc, à ce jour, définitivement perdant, et aucune
 * ligne de client ne peut le rattraper. Ce module fait tout ce qui est faisable
 * de ce côté-ci du fil :
 *
 *  - il retient le pseudo et un identifiant stable, pour que le jour où le
 *    protocole portera un `token`, il n'y ait qu'à le brancher ;
 *  - il retient le code de la dernière table, pour reproposer le lien ;
 *  - il permet à `App.tsx` de retenter le join automatiquement au chargement
 *    d'un lien `#/t/CODE`, et surtout d'AFFICHER le refus au lieu de laisser
 *    l'écran muet, ce qui était le vrai scandale.
 *
 * Le correctif complet est côté serveur : marquer le siège « absent » plutôt
 * que `null`, et le rendre réclamable par jeton pendant un délai de grâce.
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
 * Fabriqué une fois et gardé : c'est ce qui permettra un jour au serveur de
 * reconnaître « c'est le même joueur » à travers un socket neuf. Tant que le
 * protocole ne le transporte pas, il ne sert qu'à préfixer les jetons locaux.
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
