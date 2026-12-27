# Bataillotom

**TBP-005** · La bataille corse en ligne, de 2 à 8 joueurs. On pose ses cartes à tour de rôle et on tape
sur le tas dès qu'une combinaison apparaît ; le dernier à garder des cartes gagne.

- En ligne : https://bataillotom.tombp.fr
- Statut : jouable, affiché dans l'arcade (https://arcade.tombp.fr)
- Dépôt : https://github.com/Tomi-Tom/Bataillotom

## Reprendre en 2 minutes

Prendre **Node 24**. `package.json` annonce « 20 ou plus », mais Vitest et Wrangler, dans les versions
verrouillées, demandent au moins 22.19.

```bash
npm install
npm run dev          # salon local sur le port 3005 + page sur http://localhost:5175
```

`npm run dev` compile le moteur, puis lance les deux ensemble. Séparément : `npm run dev:server`
et `npm run dev:client`. Pour jouer seul, l'hôte ajoute des robots au salon.

Avant de livrer :

```bash
npm run typecheck    # les quatre paquets
npm test             # moteur, serveur, client
npm run build        # la page de production
npm run smoke:ws     # une partie, puis plus de cinq minutes de veille : aucune coupure attendue
```

Pour essayer le vrai worker sur ce PC : `npm run dev -w @bataillotom/worker`, puis viser son adresse
avec `BATAILLOTOM_CHANNEL_URL` au lancement de `npm run smoke:ws`. `BATAILLOTOM_ENDURANCE_S` règle la
durée de la veille.

## Où est quoi

```
packages/
  engine/   les règles, en TypeScript pur : ni réseau, ni horloge
  server/   le salon : tables, arbitrage des tapes, délais, robots. Partagé avec le worker
  worker/   le salon en production (Cloudflare Worker + Durable Object)
  client/   la page (React, Vite, Tailwind)
docs/       règles numérotées et décisions
vendor/     copie figée du paquet commun @tombp/arcade
```

À ouvrir en premier :

- **Règles** : `packages/engine/src/game.ts` (déroulé), `triggers.ts` (combinaisons), `deck.ts` (cartes)
- **Durées** : `packages/engine/src/pacing.ts`, et `packages/server/src/timing.ts` pour les robots
- **Réseau** : `packages/engine/src/protocol.ts` (messages), `channel.ts` (connexion)
- **Serveur** : `packages/server/src/rooms.ts` (tables, arbitrage), `app.ts` (branchement des messages)
- **Production** : `packages/worker/src/index.ts`, `porte.ts` (sites admis, limite de débit)
- **Page** : `packages/client/src/main.tsx`, `App.tsx`, puis `screens/Home.tsx`, `Lobby.tsx`, `Table.tsx`
- **Écran de jeu** : `packages/client/src/components/PileStage.tsx` (le tas), `MyBand.tsx` (la bande basse)
- **État côté page** : `packages/client/src/lib/store.ts`, `queue.ts`, `serverClock.ts`
- **Décor et styles** : `packages/client/src/vestiaire/`, `decor/`, `styles.css`

## Comment ça marche

1. Toute la bande du bas pose une carte (`game:pose`), tout le tapis tape (`game:slap`) ; au clavier,
   Espace et Entrée. Le message part par WebSocket (une connexion qui reste ouverte) sur `/ws`.
2. **Le serveur arbitre.** Il tient compte du temps de trajet et d'affichage de chacun, dans une
   limite fixe : une connexion lente ne pénalise pas, mentir sur l'heure ne rapporte rien (règle R33).
3. Il renvoie l'état (`room:state`), les évènements (`game:event`), le verdict (`game:verdict`) et la
   fin (`game:over`). La page affiche, elle ne calcule aucune règle.

**État.** Les tables vivent en mémoire dans un seul Durable Object (un petit serveur à exemplaire
unique chez Cloudflare). Rien n'est enregistré.

**Coupure.** Le navigateur garde un jeton (`bataillotom.tokens`) qui rend la place pendant 60 s. Passé
ce délai, un robot tient la place jusqu'à la fin de la partie. Au salon, la place est rendue tout de
suite. Un joueur inactif voit sa carte posée d'office après 8 s.

**Robots.** Trois niveaux (`debonnaire`, `correct`, `sale`). Ils passent par le même arbitrage que les
joueurs, avec un temps de réaction et des erreurs.

**Variantes**, choisies par l'hôte et figées pour la partie :

| Option | Défaut | Effet |
|---|---|---|
| `figuresPaient` | oui | une figure oblige le suivant à répondre |
| `sandwich` | oui | on tape sur X-Y-X |
| `suite` | oui | on tape sur trois rangs qui se suivent |
| `mariage` | non | on tape sur Roi et Dame côte à côte |
| `topBottom` | non | on tape quand le dessus égale le dessous du tas |
| `quatreMemes` | non | on tape sur quatre cartes de même rang |
| `slapIn` | oui | un éliminé revient en gagnant une tape, s'il reste au moins deux joueurs actifs |
| `deuxJeux` | non | deux paquets, soit 64 cartes |

La paire se tape toujours.

## L'univers et le téléphone

**Au téléphone**, votre paquet pose et tout le reste de l'écran tape : la carte se lance d'un geste vers le
tas, la frappe part dès que le doigt touche. Code : `packages/client/src/components/poche/` et `poche.css`.

**Un seul téléphone pour 2 à 4 joueurs** : posé à plat, le tas au centre, chacun son camp tourné vers lui.
Aucun serveur, la partie est gardée sur l'appareil. Code : `packages/client/src/local/` ; `arbitre.ts`
départage les doigts à l'heure où chacun a touché l'écran, `partie.ts` sauvegarde, `EcranLocal.tsx` affiche.
Adresse directe : `#/local`.

« Le Vestiaire » : tableau tactique, maillots, panneau lumineux, gant qui claque. Polices Graduate,
Permanent Marker et Public Sans.

**C'est la référence de la collection sur téléphone** : rien ne change de taille ni de place pendant
qu'on peut taper. Les tailles d'écran et les encoches sont gérées dans `packages/client/src/styles.css`,
le décor dans `packages/client/src/decor/Decor.tsx`. Les principes sont dans le dépôt voisin
`mini-games-docs`, fichier `docs/mobile.md`.

## Mise en ligne

- **La page part toute seule** : chaque push sur `main` est reconstruit par Vercel (`vercel.json`).
- **Le serveur se déploie à la main**, après `npx wrangler login` une fois :

```bash
npm run build -w @bataillotom/engine && npm run deploy -w @bataillotom/worker
```

Santé du serveur : https://bataillotom-salon.yamstom-worker.workers.dev/health

Variables (noms seulement) : `VITE_CHANNEL_URL` (adresse du serveur, posée dans `vercel.json`),
`ORIGINES` (sites admis, dans `packages/worker/wrangler.jsonc`), `PORT` (salon local) ; pour les
essais, `BATAILLOTOM_BOT_DELAY_MS`, `BATAILLOTOM_CHANNEL_URL`, `BATAILLOTOM_ENDURANCE_S`.

## Pièges connus

- **Redéployer le worker ferme toutes les tables en cours.**
- **Le port 5175 est aussi celui de MastomMind** : ne pas lancer les deux jeux en même temps.
- Le chemin `/ws` est une constante partagée, jamais un réglage : une variable l'avait un jour écrasé
  et fait tomber la production (décision H7).
- Dans le code partagé avec le worker, écrire `timer.unref?.()` : `unref` n'existe pas chez Cloudflare.
- Les polices Google se chargent dans `packages/client/index.html` : un `@import` placé après Tailwind
  dans le CSS est ignoré.
- `packages/worker/src/porte.test.ts` n'est lancé par aucune commande : le worker n'a pas de script `test`.
- Changer une fiche au hub ne change rien ici tant que l'archive de `vendor/` n'est pas remplacée.

## Documentation, crédits

- [docs/RULES.md](docs/RULES.md) : les règles numérotées, temps réel et robots compris
- [docs/DECISIONS.md](docs/DECISIONS.md) : les choix (D1 à D21, H1 à H7) et ce qui est laissé de côté
- [Licences des sons](packages/client/public/sounds/LICENCES.md) : tout est en CC0 (domaine public).
  Sons : Kenney.nl et contributeurs Freesound (HogantheLogan, ihitokage, nottooloud_1, Blazewasbored,
  cb9382, mmarin2358, YoshikaMiyafuji, miuziqa, NomadApe)
