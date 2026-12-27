import { useEffect } from 'react';

interface Verrou {
  release: () => Promise<void>;
}

/** Garde l'écran allumé tant qu'on joue. Refusé ou inconnu du téléphone : tant pis, sans un mot. */
export function useEcranEveille(actif: boolean): void {
  useEffect(() => {
    if (!actif) return;
    const veille = (navigator as { wakeLock?: { request: (type: 'screen') => Promise<Verrou> } }).wakeLock;
    if (veille === undefined) return;
    let verrou: Verrou | null = null;
    let fini = false;
    const demander = (): void => {
      if (document.visibilityState !== 'visible') return;
      veille.request('screen').then(
        (v) => {
          if (fini) void v.release().catch(() => undefined);
          else verrou = v;
        },
        () => undefined,
      );
    };
    demander();
    // Le téléphone reprend son verrou dès qu'on quitte la page des yeux.
    document.addEventListener('visibilitychange', demander);
    return () => {
      fini = true;
      document.removeEventListener('visibilitychange', demander);
      void verrou?.release().catch(() => undefined);
    };
  }, [actif]);
}
