/**
 * Les deux gardes du canal, hors du point d'entrée.
 *
 * (Le runtime refuse tout export nommé du module principal autre que le
 * gestionnaire et la classe de l'objet : ces outils vivent donc ici.)
 *
 * ## Les origines
 *
 * Une bascule WebSocket n'est pas soumise au CORS : le navigateur l'envoie à
 * n'importe qui, en joignant seulement son en-tête `Origin`. La variable
 * `ORIGINES` (liste séparée par des virgules, posée dans `wrangler.jsonc`)
 * refuse les bascules venues d'une autre page. Vide ou absente, elle laisse
 * tout passer. Une demande sans `Origin` (un script) passe aussi : c'est une
 * politesse, pas une sécurité — la sécurité est au serveur, qui ne croit rien
 * de ce qu'on lui dit.
 *
 * ## Le débit
 *
 * Toutes les tables vivent dans un seul objet, monofilaire : un client qui
 * inonderait le canal ralentirait tout le monde. Chaque connexion reçoit donc
 * un seau de jetons — une rafale de `RAFALE` messages, puis `PAR_SECONDE`
 * messages par seconde. Un vrai client en envoie bien moins (les glissements
 * les plus bavards sont bridés à vingt par seconde) ; celui qui vide le seau
 * est coupé, et un vrai joueur se reconnecterait avec son jeton.
 */

/** Une rafale tolérée, puis un débit soutenu, par connexion. */
export const RAFALE = 100;
export const PAR_SECONDE = 50;

/** Code de fermeture WebSocket « violation de politique ». */
export const FERMETURE_DEBIT = 1008;

/** Cette page peut-elle ouvrir le canal ? */
export function origineAdmise(origine: string | null, liste: string | undefined): boolean {
  const permises = (liste ?? '')
    .split(',')
    .map((entree) => entree.trim().replace(/\/+$/, ''))
    .filter((entree) => entree.length > 0);
  if (permises.length === 0 || origine === null) return true;
  return permises.includes('*') || permises.includes(origine);
}

/** Un seau de jetons : `accepter()` dit si le message suivant passe. */
export class Debit {
  private jetons: number;
  private dernier: number;

  constructor(
    private readonly rafale = RAFALE,
    private readonly parSeconde = PAR_SECONDE,
    private readonly maintenant: () => number = Date.now,
  ) {
    this.jetons = rafale;
    this.dernier = maintenant();
  }

  accepter(): boolean {
    const t = this.maintenant();
    this.jetons = Math.min(this.rafale, this.jetons + ((t - this.dernier) / 1000) * this.parSeconde);
    this.dernier = t;
    if (this.jetons < 1) return false;
    this.jetons -= 1;
    return true;
  }
}
