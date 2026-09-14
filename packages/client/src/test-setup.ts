/**
 * Ce que jsdom ne sait pas faire, et que l'application fait quand même.
 *
 * Chargé avant chaque fichier de test (`setupFiles` dans `vite.config.ts`).
 * Les tests en environnement `node` le traversent sans rien poser : ils n'ont
 * pas de `window`.
 */

/**
 * `window.scrollTo` — une doublure inerte.
 *
 * `App` remet le défilement en haut à chaque changement d'écran ; jsdom
 * n'implémente aucun défilement et journalise « Error: Not implemented:
 * window.scrollTo » avec une pile de vingt lignes à chaque montage. Le bruit
 * venait de trois tests et noyait les vraies sorties.
 *
 * Ce n'est pas l'application qui a tort — le code est juste, et le navigateur
 * le fait — c'est le navigateur de test qui est incomplet. On ne corrige donc
 * pas l'appel : on pose ce qui manque. Une doublure qui ne fait rien suffit,
 * parce qu'aucun test ne mesure une position de défilement ; le jour où l'un
 * le fera, il lui faudra un espion, pas ce silence.
 */
if (typeof window !== 'undefined') {
  window.scrollTo = () => undefined;
}

export {};
