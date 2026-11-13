/**
 * Estimation a priori : instantanée, elle ne bloque rien.
 *
 * Elle ne fait que choisir le palier de départ ; la sonde de temps d'image
 * (`sonde.ts`) corrige dans la seconde qui suit. Elle est donc volontairement
 * optimiste : un signal absent n'est pas un signal « bas » (Firefox et Safari
 * ne donnent pas `deviceMemory`, Safari dit toujours « Apple GPU »).
 */

import type { Palier } from './paliers.js';

export interface Signaux {
  /** `navigator.hardwareConcurrency`, ou `undefined`. */
  coeurs?: number | undefined;
  /** `navigator.deviceMemory` (Chromium seulement), ou `undefined`. */
  memoire?: number | undefined;
  /** `navigator.connection.saveData`. */
  economieDonnees?: boolean | undefined;
  /** Chaîne du GPU ; vide si inconnue, `'aucun'` si WebGL est absent. */
  gpu?: string | undefined;
  /** Doigt sur un petit écran : un téléphone. */
  petitEcranTactile?: boolean | undefined;
}

/**
 * Rendus logiciels et GPU anciens, en liste noire seulement : la chaîne d'un
 * GPU est devenue peu fiable (brouillée par Safari, Brave, Firefox), elle ne
 * sert qu'à reconnaître le pire.
 */
export const GPU_FAIBLE = /swiftshader|llvmpipe|software|mali-4|adreno \(tm\) 3|powervr sgx/i;

export function estimer(s: Signaux): Palier {
  const gpu = s.gpu ?? '';
  if (gpu === 'aucun' || GPU_FAIBLE.test(gpu)) return 'bas';
  if ((s.memoire !== undefined && s.memoire <= 2) || (s.coeurs !== undefined && s.coeurs <= 2)) {
    return 'bas';
  }
  if (
    s.economieDonnees === true ||
    (s.memoire !== undefined && s.memoire <= 4) ||
    (s.coeurs !== undefined && s.coeurs <= 4) ||
    s.petitEcranTactile === true
  ) {
    return 'moyen';
  }
  return 'haut';
}

/** Relève les signaux du navigateur. Ne lève jamais. */
export function lireSignaux(): Signaux {
  if (typeof navigator === 'undefined') return {};
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  let petitEcranTactile = false;
  try {
    petitEcranTactile =
      typeof matchMedia === 'function' &&
      matchMedia('(pointer: coarse)').matches &&
      Math.min(screen.width, screen.height) < 600;
  } catch {
    petitEcranTactile = false;
  }
  return {
    coeurs: nav.hardwareConcurrency,
    memoire: nav.deviceMemory,
    economieDonnees: nav.connection?.saveData === true,
    gpu: lireGpu(),
    petitEcranTactile,
  };
}

function lireGpu(): string {
  // jsdom n'a pas de WebGL et le dit bruyamment : on ne lui demande rien.
  if (/jsdom/i.test(navigator.userAgent)) return '';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl');
    if (!gl) return 'aucun';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const nom = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return String(nom ?? '');
  } catch {
    return '';
  }
}
