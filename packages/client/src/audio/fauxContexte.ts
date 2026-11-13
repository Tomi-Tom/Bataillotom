/**
 * Un faux contexte audio, pour les tests : il décode, branche et « joue » en
 * notant tout, sans navigateur ni oreille. Jamais importé par l'application.
 */

export interface SourceNotee {
  buffer: FauxTampon | null;
  playbackRate: { value: number };
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  /** Arguments de `start(quand, decalage)`, si la source a démarré. */
  demarre: [number, number] | null;
  arrete: number | null;
  connecteA: unknown[];
  connect: (n: unknown) => unknown;
  start: (quand?: number, decalage?: number) => void;
  stop: (quand?: number) => void;
}

export interface GainNote {
  gain: { value: number; cibles: [number, number, number][]; setTargetAtTime: (v: number, t: number, c: number) => void };
  connecteA: unknown[];
  connect: (n: unknown) => unknown;
}

export class FauxTampon {
  readonly sampleRate = 48000;
  readonly numberOfChannels = 1;
  readonly length: number;
  constructor(
    readonly nom: string,
    readonly duration = 0.5,
    /** Échantillons de silence en tête. */
    readonly silence = 0,
  ) {
    this.length = Math.round(duration * this.sampleRate);
  }
  getChannelData(): Float32Array {
    const d = new Float32Array(Math.min(this.length, 48000));
    for (let i = this.silence; i < d.length; i += 1) d[i] = 0.5;
    return d;
  }
}

export function fauxContexte(options: { refuse?: (nom: string) => boolean; etat?: AudioContextState } = {}) {
  const sources: SourceNotee[] = [];
  const gains: GainNote[] = [];
  const panoramiques: { pan: { value: number } }[] = [];
  const sortie = { nom: 'bus', connect: () => undefined };
  const ctx = {
    state: options.etat ?? ('running' as AudioContextState),
    currentTime: 10,
    baseLatency: 0.005,
    outputLatency: 0.02,
    decodeAudioData(octets: ArrayBuffer, ok?: (b: AudioBuffer) => void, ko?: (e: unknown) => void) {
      const nom = new TextDecoder().decode(octets);
      if (options.refuse?.(nom)) {
        const erreur = new Error(`indécodable : ${nom}`);
        ko?.(erreur);
        return Promise.reject(erreur);
      }
      const tampon = new FauxTampon(nom, nom.startsWith('ambiance') ? 20.02 : 0.5, nom.startsWith('ambiance') ? 960 : 0) as unknown as AudioBuffer;
      ok?.(tampon);
      return Promise.resolve(tampon);
    },
    createBufferSource() {
      const s: SourceNotee = {
        buffer: null,
        playbackRate: { value: 1 },
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        demarre: null,
        arrete: null,
        connecteA: [],
        connect(n: unknown) {
          s.connecteA.push(n);
          return n;
        },
        start(quand = 0, decalage = 0) {
          s.demarre = [quand, decalage];
        },
        stop(quand = 0) {
          s.arrete = quand;
        },
      };
      sources.push(s);
      return s;
    },
    createGain() {
      const g: GainNote = {
        gain: {
          value: 1,
          cibles: [],
          setTargetAtTime(v: number, t: number, c: number) {
            g.gain.cibles.push([v, t, c]);
          },
        },
        connecteA: [],
        connect(n: unknown) {
          g.connecteA.push(n);
          return n;
        },
      };
      gains.push(g);
      return g;
    },
    createStereoPanner() {
      const p = { pan: { value: 0 }, connect: (n: unknown) => n };
      panoramiques.push(p);
      return p;
    },
  };
  return { ctx: ctx as unknown as AudioContext, brut: ctx, sortie: sortie as unknown as AudioNode, sources, gains, panoramiques };
}

/** Un chargeur qui rend le nom du fichier comme octets, et note les URL. */
export function fauxChargeur(absents: (url: string) => boolean = () => false) {
  const urls: string[] = [];
  const charger = (url: string): Promise<ArrayBuffer> => {
    urls.push(url);
    if (absents(url)) return Promise.reject(new Error(`404 ${url}`));
    const nom = url.slice(url.lastIndexOf('/') + 1);
    return Promise.resolve(new TextEncoder().encode(nom).buffer as ArrayBuffer);
  };
  return { charger, urls };
}
