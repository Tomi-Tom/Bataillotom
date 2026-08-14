# Bataillotom

La bataille corse en ligne, de 2 à 8 joueurs. On crée une table, on partage le
code, on distribue les cartes, et on tape quand un déclencheur apparaît. Le
premier à frapper le tas ramasse. La pénalité figure interrompt le rythme et
oblige le suivant à répondre. Le dernier avec des cartes gagne.

**En ligne :** https://bataillotom.tombp.fr
**Source :** https://github.com/Tomi-Tom/Bataillotom

## Stack

| Brique | Choix | Pourquoi |
| --- | --- | --- |
| Moteur de règles | TypeScript pur, sans dépendance | testable seul, partagé entre serveur et client |
| Serveur | Node + Express + Socket.IO | temps réel bidirectionnel, autorité unique sur l'état et l'arbitrage du tap |
| Client | React 19 + Vite + Tailwind CSS 4 + Motion | itération rapide, animations fluides |
| Tests | Vitest | les règles de la bataille corse sont un terrain à pièges, elles sont couvertes ligne à ligne |

Le serveur est **l'unique autorité** : il horodate les taps (premier reçu
gagne), calcule le retard de chaque tappeur, et revalide chaque action avec le
moteur. Le client est muet — il envoie des actions, reçoit des vues et des
événements, et les met en scène. Le moteur ne connaît ni le réseau ni
l'horloge : tout le timing est de la responsabilité du serveur.

## Organisation

```
api/socket.ts                point d'entrée temps réel pour Vercel Serverless
packages/
  engine/   moteur de bataille corse (paquet, déclencheurs, défi, machine à états)
  server/   rooms, protocole Socket.IO, arbitrage du tap, timers, factory serveur
  client/   interface de jeu React (Pile, Main, Tap, RetardBadge, Défi)
docs/
  RULES.md      les règles numérotées R1 à R32. Les tests les citent.
  DECISIONS.md  les arbitrages (D1..D21, H1..H6) et ce qui est hors périmètre.
```

## Démarrage

```bash
npm install
npm run dev        # serveur sur :3005, client sur http://localhost:5175
```

Puis ouvrir http://localhost:5175. Le client Vite proxyfie `/socket.io` vers le
serveur sur le port 3005. Pour jouer à plus de deux, on partage le code de la
room affiché à l'écran du lobby.

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run dev` | build moteur + serveur et client en parallèle, rechargement à chaud |
| `npm run build` | build de production : moteur (`tsc`) puis client (`vite build`) |
| `npm test` | tests du moteur de règles (91 tests) |
| `npm run test -w @bataillotom/server` | tests du serveur (18 tests) |
| `npm run typecheck` | vérification TypeScript des trois paquets |

## Comment c'est tenu

Le moteur est la seule source de vérité sur les règles. Le serveur ne les
réimplémente pas, le client encore moins : il reçoit `legalMoves` tout calculé
et n'a plus qu'à allumer les boutons correspondants. Le moteur est pur,
déterministe (via un `Rng` injecté, aucun `Math.random`), et immuable.

Un fuzz de robustesse joue 2000 parties complètes sur plusieurs combinaisons
d'options et vérifie à chaque étape les invariants : conservation des cartes
(32 ou 64, jamais détruites), `turn` sur un siège actif, phase dans les 5
valeurs valides. Quand on casse volontairement une règle, il échoue.

## Options

L'hôte coche les variantes à la création de la room. Elles sont figées pour
toute la partie.

| Option | Défaut | Effet |
| --- | --- | --- |
| `figuresPaient` | vrai | Les figures (V, D, R, A) ouvrent un défi : le suivant doit répondre. |
| `sandwich` | vrai | Déclencheur sandwich (X-Y-X). |
| `suite` | vrai | Déclencheur suite de 3 rangs consécutifs. |
| `mariage` | faux | Déclencheur mariage (Roi + Dame côte à côte). |
| `topBottom` | faux | Déclencheur top-bottom (dessus = dessous du tas). |
| `quatreMemes` | faux | Déclencheur quatre mêmes (4 cartes de même rang en haut du tas). |
| `slapIn` | vrai | Un éliminé peut réintégrer en gagnant un tap (si ≥ 2 actifs). |
| `deuxJeux` | faux | Joue avec deux paquets (64 cartes). |

La paire est toujours active, quelle que soit la configuration.

## Documentation

- [`docs/RULES.md`](docs/RULES.md) — les règles numérotées de la bataille corse.
- [`docs/DECISIONS.md`](docs/DECISIONS.md) — les décisions de design et leur pourquoi.

## Hub

Bataillotom fait partie de l'arcade **https://arcade.tombp.fr** — le hub qui
rassemble les mini-jeux. Chaque partie terminée ramène vers le hub.
