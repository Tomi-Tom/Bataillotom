# Bataillotom — Décisions de design

Ce document archive les arbitrages pris pendant l'implémentation, avec leur
**pourquoi**. Une décision n'est pas une règle (voir `RULES.md`) : c'est le
raisonnement qui a fixé un choix là où le cahier des charges laissait une zone
d'ombre, ou là où l'implémentation a révélé une ambiguïté.

---

## Décisions de jeu (D1..D12)

### D1 — Paquet de 32 cartes (rangs 7-A)

Le paquet de 32 cartes (7, 8, 9, 10, V, D, R, A — 4 enseignes) est réutilisé tel
quel de Belotom.

**Pourquoi.** Familiarité des joueurs avec ce paquet régional, et surtout
réutilisation des assets de cartes déjà produits (WebP) dans le monorepo. On ne
repart pas de zéro sur le graphisme. Le paquet de 52 cartes n'apporterait rien au
jeu : la bataille corse se joue très bien sur 32, et les rangs 2-6 n'ont aucun
rôle particulier ici.

### D2 — 2 à 8 joueurs

La partie accepte de 2 à 8 joueurs.

**Pourquoi.** En dessous de 2, il n'y a pas de jeu. Au-dessà de 8, le tas devient
imprévisible (un déclencheur apparaît presque à chaque pose) et les tours sont
trop espacés pour être engageants. 8 est le seuil raisonnable d'une bataille
corse conviviale.

### D3 — Arbitrage par horodatage serveur (premier tap reçu gagne)

C'est l'horodatage serveur à la réception du tap qui fait foi. Le premier tap
reçu gagne le tas. Le retard de chaque tappeur est calculé et affiché en
millisecondes (`0` pour le gagnant).

**Pourquoi.** C'est le modèle le plus juste techniquement pour un jeu de
réflexe en ligne : on ne fait pas confiance à l'horodatage client (manipulable,
décalé par la latence réseau). Le serveur est l'autorité temporelle. Afficher le
retard en ms rend la défaite de vitesse acceptable et même savoureuse (« +127
ms »), au lieu d'être arbitraire.

### D4 — Le joueur courant clique pour poser (pas auto-posé sauf timeout)

À son tour, c'est le joueur qui clique pour poser sa carte. Le serveur ne pose
automatiquement que sur timeout (`TURN_TIMEOUT_MS`).

**Pourquoi.** Contrôle joueur : la pose est un acte, pas une formalité. On
évite l'auto-posé permanent qui rendrait le jeu passif. Le timeout existe
seulement pour débloquer une partie où quelqu'un s'est déconnecté ou ne joue
plus — c'est une sécurité, pas le chemin normal.

### D5 — Pendant un défi, les déclencheurs de tap sont désactivés

Quand un défi (pénalité figure) est en cours, les déclencheurs de tap ne sont
pas évalués. On ne peut pas taper pendant un défi.

**Pourquoi.** Priorité au défi. Si les deux mécanismes étaient actifs
simultanément, il faudrait arbitrer qui gagne entre un tappeur et le résolveur
de défi — une ambiguïté inutile. La pénalité figure est un sous-jeu fermé : le
challenger ramasse le tas s'il gagne le défi, point. Les déclencheurs reprennent
dès que le défi est résolu.

### D6 — Distinction « trop tard » (pas de burn) vs « faux tap » (burn)

Taper **après** qu'un déclencheur a déjà été résolu (quelqu'un a gagné le tas)
n'est pas une faute : le retard est enregistré, mais aucune carte n'est
brûlée. Taper **sans** déclencheur actif est un faux tap : la carte du dessus
de la main part dans les brûlées.

**Pourquoi.** Le « trop tard » n'est pas une faute, juste une défaite de
vitesse — on a vu le déclencheur, on a tapé, mais quelqu'un a été plus rapide.
Brûler une carte pour ça serait injuste et pénaliserait l'attention. Le faux
tap, lui, est une erreur de jugement (on tape alors qu'il n'y a rien) : la
pénalité est légitime.

### D7 — Figures paient activées par défaut, désactivables

L'option `figuresPaient` est vraie par défaut, mais l'hôte peut la décocher.

**Pourquoi.** La bataille corse classique inclut la pénalité figure — c'est
ce qui distingue ce jeu d'un simple « tape sur la paire ». Mais certains
groupes jouent sans, en mode « tap pur ». Offrir l'option couvre les deux
familles sans imposer la variante la plus complexe.

### D8 — Pénalité figure As=4, Roi=3, Dame=2, Valet=1

Les essais accordés au joueur qui répond : As = 4, Roi = 3, Dame = 2, Valet = 1.
Pas de Joker en v1.

**Pourquoi.** Convention standard de la bataille corse : plus la figure est
forte, plus le suivant a de chances de se rattraper. Le Joker n'existe pas en v1
car le type `Rank` est une union fermée (pas de `'Joker'`) et qu'il n'y a pas
d'asset pour le représenter. Le code garde un commentaire défensif : si on
ajoute le Joker plus tard (`deuxJeux`), il vaudra 5 essais.

### D9 — Paire toujours active, sandwich+suite par défaut, autres en options

La paire est toujours active (pas pilotée par une option). Sandwich et suite
sont actifs par défaut. Mariage, top-bottom et quatre-mêmes sont désactivés par
défaut.

**Pourquoi.** La paire est le déclencheur universel de la bataille corse — la
retirer change la nature du jeu. Sandwich et suite sont les déclencheurs les
plus courants dans les variantes familiales. Mariage, top-bottom et
quatre-mêmes sont des variantes régionales : on les propose mais on ne les
impose pas.

### D10 — Ordre naturel non circulaire pour les suites

L'ordre naturel est `7 < 8 < 9 < 10 < J < Q < K < A`. Il est **non circulaire** :
`A-7-8` n'est pas une suite (l'As ne boucle pas sur le 7).

**Pourquoi.** Plus simple à comprendre, et standard pour la bataille corse sur
32 cartes. Le wrap-around (A-7-8 valide) existe dans certaines variantes mais
ajoute une ambiguïté (l'As est-il haut ou bas ?) sans valeur de jeu ici. On
fixe l'As comme carte la plus haute, point.

### D11 — Slap-in activé par défaut, exige ≥ 2 actifs

Un éliminé peut réintégrer en gagnant un tap, mais seulement si au moins 2
joueurs sont encore actifs.

**Pourquoi.** Le slap-in permet les retours spectaculaires qui font le sel de la
bataille corse en ligne — on n'est jamais vraiment mort. Mais à 2 joueurs, si
l'éliminé peut réintégrer tant qu'il y a « ≥ 1 actif », le duel ne finit jamais :
l'éliminé tape, revient, perd, revient… L'exigence de ≥ 2 actifs coupe ce cas
sans fin tout en préservant l'esprit du mécanisme.

### D12 — Conservation des cartes (burn, forfait)

Les 32 (ou 64) cartes sont **toujours présentes** : jamais une carte n'est
détruite. Les faux taps et les forfaits envoient les cartes dans les brûlées
(opaques), pas à la corbeille. Le fuzz de 2000 parties valide cet invariant à
chaque étape.

**Pourquoi.** Un invariant de conservation rend le moteur auditable : la somme
`tas + brûlées + toutes les mains` est constante. Si une carte disparaissait, le
fuzz le détecterait immédiatement. C'est aussi fidèle au jeu physique : on ne
retire jamais une carte de la table.

---

## Décisions moteur (D13..D15)

### D13 — Phase « resolved » transitoire

Le type `Phase` contient une valeur `'resolved'` qui représente l'instant
instantané entre un tap gagnant et le retour à `'pose'`. En pratique, le moteur
rebascule à `'pose'` (ou `'over'`) dans le même `applyAction` : la phase
`'resolved'` n'est jamais produite à l'extérieur du moteur.

**Pourquoi.** Défensif. On modélise explicitement la transition plutôt que de
compter sur un état implicite (`slapWinner` non null + tas vide). Le cas 2 du
moteur (« trop tard ») teste d'ailleurs aussi la combinaison `phase === 'pose'`
+ `slapWinner !== null` + tas vide, pour rester robuste même si
`'resolved'` n'est jamais atteint.

### D14 — Le moteur traite le « trop tard » sans lever `IllegalActionError`

Le spec 3.4 §5 initial prévoyait que le serveur intercepte les taps trop tard
pour ne pas les passer au moteur. En implémentation, le moteur traite
lui-même le cas « trop tard » (cas 2) : il écrit juste le retard et émet
`slap-resolved`, sans lever d'erreur et sans brûler de carte.

**Pourquoi.** Plus simple. Pas d'interception serveur à maintenir, pas de
logique dupliquée entre serveur et moteur. Le moteur est l'autorité complète sur
le tap : il distingue les trois cas (gagnant, trop tard, faux tap) lui-même. Le
serveur se contente d'horodater et de transmettre.

### D15 — Events réseau namespacés `room:` / `game:`

Les events Socket.IO sont préfixés : `room:join`, `room:ready`, `room:leave`,
`room:rematch`, `room:state` pour le cycle de vie d'une room ; `game:pose`,
`game:slap`, `game:event`, `game:over` pour les coups d'une partie. `kicked` est
émis vers un siège expulsé.

**Pourquoi.** Le spec 5.4 initial listait des events simples (`join`, `pose`,
`slap`…). Le namespacing `room:` / `game:` aligne Bataillotom sur la convention
moderne du monorepo (Lutom l'a adopté) : on distingue au premier coup d'œil ce
qui relève du matchmaking de ce qui relève du jeu. C'est aussi plus lisible dans
les logs et les tests d'intégration.

---

## Décisions d'implémentation (D16..D21)

### D16 — `resolveDefiFailed` force la phase explicitement

Quand un défi échoue, `resolveDefiFailed` fixe la phase à `'over'` ou `'pose'`
explicitement, au lieu de prendre `checkGameOver.phase` tel quel.

**Pourquoi.** `checkGameOver` préserve l'ancienne phase quand il reste plus
d'un actif (il ne renvoie `'over'` que quand il reste exactement un joueur).
Sans cette correction, la phase restait à `'defi'` après un échec de défi alors
que > 1 joueurs étaient encore actifs — un état incohérent. Bug trouvé et
corrigé pendant la Phase 3. Cohérent avec `applySlap` cas 1, qui gère aussi la
phase explicitement.

### D17 — `applyForfait` avance le turn par `findIndex` (pas `nextActiveSeat`)

`applyForfait` utilise `findIndex` pour calculer le prochain siège actif, là où
`doPose` et `applySlap` utilisent `nextActiveSeat` (qui respecte la `direction`).

**Pourquoi.** Dette technique de la Phase 3. Fonctionnellement équivalent en v1
puisque `direction = 1` (horaire) : les deux approches donnent le même siège. La
différence apparaîtrait si on activait un sens variable — alors il faudrait
unifier `applyForfait` sur `nextActiveSeat`. On laisse tel quel pour v1 ; c'est
marqué comme dette.

### D18 — Bug turn-actif trouvé par le fuzz (Phase 4)

`doPose` et `applySlap` cas 3 pouvaient laisser le `turn` sur un siège fraîchement
vidé de ses cartes (non encore marqué éliminé). L'invariant « turn sur un siège
actif » était violé.

**Pourquoi.** Corrigé : les éliminations sont calculées **avant** `nextActiveSeat`
dans `doPose`, et `applySlap` cas 3 avance le turn si le fautif-qui-devient-turn
est éliminé. Le fuzz de 2000 parties valide l'invariant à chaque étape. C'est
l'exemple type d'un bug que seul un fuzz long trouve : il apparaît dans des
configurations rares (ancien `defiSeat` vidé en défi, faux tap sur le turn).

### D19 — roomCode exposé au client via ack `room:join` + `room:state`

Le code de la room est renvoyé au client dans l'accusé `room:join` **et** dans
chaque `room:state`, pas seulement dans le champ saisi par le joiner.

**Pourquoi.** Le créateur (seat 0) n'a pas saisi de code — il a cliqué
« Créer ». Il doit pourtant connaître son code pour le partager aux autres
joueurs. Le serveur est la source unique de vérité : le client mémorise le code
depuis le ack, pas depuis un champ de formulaire. Correction pendant la Phase
6, quand on s'est rendu compte que le créateur ne pouvait pas inviter
personne.

### D20 — Client en Tailwind v4 (pas CSS pur)

Le client utilise Tailwind CSS v4 (`@tailwindcss/vite`), alors que le hub utilise
du CSS pur.

**Pourquoi.** Cohérence avec le monorepo : Lutom et Belotom utilisent tous deux
Tailwind v4 pour leurs clients. Suivre la convention réduit la friction quand on
passe d'un jeu à l'autre. Le hub, lui, reste en CSS pur car c'est un petit
point d'agrégation sans logique de composant — Tailwind serait surdimensionné.

### D21 — Vercel Socket.IO serverless, état en mémoire, pas d'adaptateur Redis

Les rooms vivent en mémoire dans le processus de la fonction serverless. Pas
d'adaptateur Redis pour synchroniser plusieurs conteneurs. Le client retombe en
long-polling si le websocket n'est pas maintenu.

**Pourquoi.** Hors périmètre v1. Un adaptateur Redis ajouterait une dépendance
d'infrastructure (Redis managé) pour un mini-jeu où une room recycle son
conteneur toutes les quelques minutes au pire. Acceptable : la bataille corse est
une partie courte, et un recyclage de conteneur ferme simplement la table en
cours (comme un redéploiement). Si le jeu monte en charge, Redis sera le
prochain chantier.

---

## Décisions de hub et déploiement (H1..H6)

### H1 — Bataillotom = TBP-005 dans le registre GAMES.md + hub

Bataillotom est enregistré sous l'identifiant `TBP-005` dans le fichier
`GAMES.md` du monorepo et dans le hub `arcade.tombp.fr`.

**Pourquoi.** Convention du monorepo : chaque jeu a un identifiant stable
`TBP-NNN` que le hub lit pour construire sa liste. Suivre la convention rend
Bataillotom découvrable depuis le hub sans branchement spécial.

### H2 — Nouveau motif d'étiquette `art: 'bataille'` dans CoverArt.tsx

Le hub affiche une illustration de couverture par jeu. Bataillotom introduit un
nouveau motif `art: 'bataille'` dans le composant `CoverArt.tsx` du hub.

**Pourquoi.** Chaque jeu a un visuel distinct dans la grille du hub. La
bataille corse mérite son propre motif (cartes empilées, tas) plutôt que de
récupérer celui d'un autre jeu.

### H3 — Repo GitHub `Tomi-Tom/Bataillotom`

Le dépôt source est `https://github.com/Tomi-Tom/Bataillotom`, dans le namespace
maison.

**Pourquoi.** Namespace cohérent avec les autres jeux du monorepo (Lutom,
Belotom, Yamstom). Le nom `Bataillotom` suit la convention `<jeu>tom`.

### H4 — Déploiement Vercel, framework null, fonction serverless `/api/socket`

Déploiement sur Vercel (team `team_cKDpHic8zI4AFWmklOqnysdp`). `vercel.json`
déclare `framework: null`, une fonction serverless `api/socket.ts` à la racine
(`maxDuration: 300`), et sert `packages/client/dist` en statique. Le fichier
`api/socket.ts` se contente d'exporter le serveur HTTP fabriqué par
`createBataillotomServer()` (`packages/server/src/server.ts`) — la plateforme
gère l'écoute. Le path Socket.IO est déduit de l'environnement : `/api/socket`
sur Vercel (`process.env.VERCEL`), `/socket.io` en standalone.

**Pourquoi.** Vercel ne reconnaît pas un framework monorepo custom : `framework:
null` lui dit de ne pas présumer. La fonction serverless porte Socket.IO ; on
exporte le même serveur qu'en standalone plutôt que de bricoler un handler
`res.socket.server.io` — le montage est identique des deux côtés, donc testé
partout. La convention `api/socket.ts` à la racine est partagée par tout le rack
(Lutom, Belotom, MastomMind) : Vercel cherche les fonctions dans `api/` à la
racine, pas dans `packages/server/`. Le client buildé est servi en statique
depuis l'output Vite.

### H5 — Sous-domaine `bataillotom.tombp.fr`

L'application est servie sur `https://bataillotom.tombp.fr`. Le sous-domaine
pointe vers Vercel via un CNAME Scaleway.

**Pourquoi.** Convention du monorepo : chaque jeu a son sous-domaine sur
`tombp.fr` (`ludotom.tombp.fr`, `belotom.vercel.app`…). Le DNS est géré côté
Scaleway — l'intervention est manuelle (le UUID Scaleway n'est pas un token
API scriptable). Une fois le CNAME posé, Vercel gère le certificat
automatiquement.

### H6 — Lien BackToHub vers `https://arcade.tombp.fr`

Le composant `BackToHub` (présent sur l'écran d'accueil et l'écran de fin de
partie) pointe vers `https://arcade.tombp.fr`.

**Pourquoi.** Convention `GAMES.md` du monorepo : chaque jeu ramène vers le hub.
Un jeu qui ne se quitte pas est un cul-de-sac — une fois la partie finie, on doit
pouvoir repartir choisir autre chose sans passer par la barre d'adresse. Le lien
est volontairement discret pour ne pas concurrencer les actions de jeu.

### H7 — Le salon dans un Durable Object Cloudflare

Le temps réel quitte Socket.IO pour un **WebSocket natif**, et la fonction
Vercel pour un **Durable Object** unique (`bataillotom-salon`, classe `Salon`,
adossée à SQLite — la seule forme offerte par le palier gratuit). La bascule est
commandée par une seule variable au build du client, `VITE_CHANNEL_URL` : vide,
rien ne change et Socket.IO continue de servir ; renseignée, le client vise le
Durable Object.

**Pourquoi.** Une fonction Vercel plafonne une invocation à 300 secondes, et une
connexion WebSocket vit *dans* l'invocation : une partie longue se faisait
couper net. Un Durable Object n'a pas ce plafond. Mesuré par la sonde
d'endurance (`npm run smoke:ws`) contre le Durable Object local :
**390,4 secondes tenues, zéro coupure**, contre 300 auparavant — 208 évènements
de jeu reçus pendant la veille, le plus long silence étant de 8 secondes, et le
canal répondait encore à une demande à l'arrivée. Un canal ouvert mais muet ne
prouverait rien : la sonde échoue aussi sur ce cas-là.

Bataillotom y gagne deux fois. C'est le seul jeu du rack où l'on frappe l'écran :
l'arbitre horodate les taps à la réception et publie des écarts réels (R19). Une
fonction se duplique à la demande et éparpille les tables entre des processus qui
ne se voient pas — ce qui rendrait ces écarts faux ; un objet nommé est unique et
monofilaire, donc aucun arbitrage ne s'y croise.

**Ce qui n'a pas été réécrit.** `attachGame` et `RoomManager` n'ont pas bougé
d'une ligne. Une **façade compatible Socket.IO** (`channel-io.ts`) imite la
petite part réellement utilisée — `io.on('connection')`, `socket.on(event,
(payload, ack) => …)`, `io.to(cible).emit(…)`, `join`/`leave`, et le sac
`socket.data`. Réécrire l'aiguillage aurait été autant d'occasions de se tromper
sur un siège ou un accusé, dans le jeu qui pardonne le moins.

**Trois gardes, chacune payée ailleurs avant d'être posée ici.**

1. Le chemin du canal natif (`CHANNEL_PATH = '/ws'`) est une **constante
   partagée**, jamais un réglage. `SOCKET_PATH` ne concerne que Socket.IO.
   `channelUrlFrom()` jette tout chemin qu'on lui donnerait : une adresse
   séparée signifie canal natif, et son chemin est le sien. Une variable
   d'environnement avait un jour écrasé celui de Socket.IO et fait tomber la
   production.
2. `.unref()` n'existe pas dans un Worker : tous les appels sont optionnels
   (`timer.unref?.()`), sans quoi la première minuterie armée lèverait.
3. Les types de `socket.io` s'importent en `import type` **seulement** : ils
   sont effacés à la compilation, et le paquet ne part donc pas dans le Worker.

**Hibernation : non.** Les minuteries de tour, de défi et de fenêtre de tap
vivent en mémoire ; une table endormie au milieu d'une fenêtre se réveillerait
avec un arbitrage à rendre. Le palier gratuit offre ~28 h d'objet éveillé par
jour, très au-delà du trafic actuel.

**Reste à faire pour déployer.** `npm run deploy -w @bataillotom/worker`, puis
poser `VITE_CHANNEL_URL` dans le projet Vercel et reconstruire le client. Tant
que la variable est absente, la production reste sur Socket.IO — les deux
transports ont chacun leur gestionnaire, donc leurs tables, et une table ouverte
sur l'un est invisible depuis l'autre : la bascule se fait d'un bloc.
