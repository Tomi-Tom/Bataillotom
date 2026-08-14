# Bataillotom — Règles de référence

Document normatif. Toute règle porte un identifiant `Rn` **citable par les tests**
(`it('R7 — une paire déclenche un tap', ...)`). En cas de désaccord entre le code
et ce document, c'est le code qui a tort.

Bataillotom est la bataille corse (Egyptian Rat Screw) en ligne, de 2 à 8 joueurs.
On distribue toutes les cartes, on pose à tour de rôle sur le tas, et on tape
quand un déclencheur apparaît. Le premier à taper ramasse le tas. La pénalité
figure (le « défi ») interrompt ce rythme : une figure posée oblige le suivant à
répondre. Le dernier joueur avec des cartes gagne.

---

## Déroulement d'un coup

1. À son tour, le joueur courant **pose** la carte du dessus de sa main sur le
   tas.
2. **Si la carte est une figure** et que l'option `figuresPaient` est active, un
   **défi** s'ouvre : le joueur suivant doit répondre (R14–R18). Les
   déclencheurs de tap sont désactivés pendant le défi (R18, D5).
3. **Sinon, on détecte les déclencheurs de tap** sur le tas (R7–R12).
   - S'il y en a au moins un, une **fenêtre de tap** s'ouvre (R13). Le premier
     joueur à taper gagne le tas et entame (R19, R20).
   - S'il n'y en a pas, c'est au joueur suivant (R6).
4. Un tap gagnant ramasse le tas + les cartes brûlées, les met au fond de la
   main, et le gagnant devient le joueur courant (R13).
5. Un joueur sans cartes est **éliminé** (R23). La partie s'arrête quand il ne
   reste qu'un seul joueur (R26).

---

## 1. Règles générales

- **R1** — Le but est d'être le **dernier joueur avec des cartes** (ou le seul
  non-éliminé).
- **R2** — Une partie oppose de **2 à 8 joueurs**. Chaque joueur occupe un
  **siège** (`seat`), numéroté de `0` à `n-1`. L'ordre des sièges est l'ordre de
  jeu.
- **R3** — Le **paquet** compte **32 cartes** (rangs 7 à As, 4 enseignes) par
  défaut ; **64 cartes** si l'option `deuxJeux` est cochée (deux paquets de 32).
- **R4** — **Distribution** : toutes les cartes sont distribuées équitablement
  (round-robin, ±1 carte entre les joueurs). Le **premier joueur** est tiré au
  sort via le générateur aléatoire injecté.
- **R5** — **Sens** : **horaire** (`direction = 1`). Le sens est unique en v1 ;
  le champ `direction` est réservé pour une évolution future.
- **R6** — **Déroulement** : à son tour, le joueur courant pose la carte du
  dessus de sa main sur le tas. Puis c'est au joueur suivant (sauf déclencheur,
  figure, ou défi en cours).

---

## 2. Déclencheurs de tap (le cœur du jeu)

Quand la pose d'une carte révèle un déclencheur, une **fenêtre de tap** s'ouvre.
Les déclencheurs sont évalués sur les **rangs** des cartes du tas (les enseignes
n'importent pas). Les cartes **brûlées** ne participent jamais : elles sont
opaques, face cachée, et n'influencent aucun déclencheur.

- **R7** — **Paire** (toujours active, non pilotée par une option) : les 2
  dernières cartes du tas ont le même rang.
- **R8** — **Sandwich** (option `sandwich`, active par défaut) : la 1ère et la
  3ème dernière carte du tas ont le même rang (ex. `7-X-7`). La carte du milieu
  est libre.
- **R9** — **Suite** (option `suite`, active par défaut) : les 3 dernières
  cartes du tas sont en ordre croissant ou décroissant consécutif (ex. `7-8-9`
  ou `9-8-7`). L'ordre naturel est `7 < 8 < 9 < 10 < J < Q < K < A`. Il est
  **non circulaire** : `A-7-8` n'est pas une suite.
- **R10** — **Mariage** (option `mariage`, désactivé par défaut) : un Roi et une
  Dame côte à côte (`K-Q` ou `Q-K`) sur le dessus du tas.
- **R11** — **Top-Bottom** (option `topBottom`, désactivé par défaut) : la carte
  du dessus du tas a le même rang que la carte du dessous (la première posée).
  Exige au moins 2 cartes dans le tas.
- **R12** — **Quatre mêmes** (option `quatreMemes`, désactivé par défaut) : les 4
  dernières cartes du tas ont le même rang (consécutives sur le dessus). Ce
  déclencheur implique toujours une paire (R7) sur les 2 dernières.
- **R13** — Quand un déclencheur est révélé par la pose d'une carte, une **fenêtre
  de tap** s'ouvre. Le **premier joueur à taper** gagne le tas (toutes les cartes
  du tas **plus** les cartes brûlées). Il les met au fond de sa main et entame
  le tour suivant (il devient le joueur courant).

---

## 3. Pénalité figure (le défi)

- **R14** — **Figures qui paient** (option `figuresPaient`, activée par défaut) :
  quand une figure (Valet, Dame, Roi ou As) est posée, le joueur suivant doit
  « répondre ». Les figures sont `J`, `Q`, `K`, `A`. Pas de Joker en v1.
- **R15** — **Essais** : `As = 4` essais, `Roi = 3`, `Dame = 2`, `Valet = 1`. Le
  joueur suivant a ce nombre de cartes pour poser une autre figure. Tant qu'il
  pose des non-figures, il épuise ses essais un à un, et c'est à lui de continuer
  à poser.
- **R16** — **Relay** : si le joueur qui répond pose une figure pendant le défi,
  il devient le nouveau challenger, et c'est au joueur d'après de répondre avec
  les essais accordés par la nouvelle figure. Le défi se propage.
- **R17** — **Échec du défi** : si le joueur qui répond épuise ses essais sans
  poser de figure, le challenger ramasse le tas (plus les cartes brûlées) et
  entame le tour suivant.
- **R18** — **Pendant un défi, les déclencheurs de tap sont désactivés** :
  priorité au défi, les déclencheurs ne sont pas évalués tant que le défi n'est
  pas résolu (D5). On ne peut pas taper pendant un défi.

---

## 4. Tap — arbitrage et pénalités

- **R19** — **Arbitrage** : c'est l'horodatage serveur qui fait foi — le premier
  tap reçu gagne. Le **retard** de chaque tappeur est affiché en millisecondes
  (`0` pour le gagnant, `> 0` pour les retardataires).
- **R20** — **Trop tard** : taper après qu'un déclencheur a déjà été résolu
  (quelqu'un a gagné le tas) **n'est pas une faute** — le retard est enregistré
  mais **aucune carte n'est brûlée**. La main du tappeur reste intacte (D6).
- **R21** — **Faux tap** : taper sans déclencheur actif (fenêtre fermée, pas de
  déclencheur sur le tas) = la carte du dessus de la main du fautif va dans les
  **brûlées** (cartes opaques qui ne déclenchent rien). Si le fautif n'a plus de
  cartes après le burn, il est **éliminé**.
- **R22** — **Fenêtre expirée** : si personne ne tape dans le délai
  (`TAP_WINDOW_MS = 1500 ms`), le tour reprend : le joueur courant pose
  automatiquement la carte suivante de sa main (le `turn` n'a pas avancé pendant
  la fenêtre).

---

## 5. Élimination et réintégration

- **R23** — **Élimination** : un joueur sans cartes est éliminé. Le jeu continue
  avec les autres. Un joueur éliminé ne peut ni poser ni taper hors déclencheur.
- **R24** — **Slap-in** (option `slapIn`, activée par défaut) : un joueur
  éliminé peut **réintégrer** en gagnant un tap, **seulement si au moins 2
  joueurs sont encore actifs**. En gagnant le tas, il récupère des cartes et
  n'est plus éliminé. À moins de 2 actifs, le slap-in est interdit (le duel à 2
  sans fin est évité).
- **R25** — **Forfait** : un joueur peut déclarer forfait à tout moment. Ses
  cartes vont dans les **brûlées** (conservation, opaques — elles ne
  déclenchent rien). Il est éliminé.

---

## 6. Fin de partie

- **R26** — La partie se termine quand **un seul joueur** a encore des cartes.
  Il est déclaré **gagnant**.
- **R27** — **Revanche** : après une partie, les joueurs peuvent relancer une
  revanche dans la même room, avec les mêmes options ou de nouvelles. La room
  ne redescend pas au matchmaking.

---

## 7. Timing

Le moteur est pur et sans horloge : tout le timing est de la responsabilité du
serveur (arbitre temporel). Ces constantes bornent les fenêtres.

- **R28** — **Tour** : `TURN_TIMEOUT_MS = 8000 ms` — si le joueur courant ne
  pose pas, une carte est posée automatiquement pour lui.
- **R29** — **Tempo minimum** : `TEMPO_MIN_MS = 400 ms` entre deux poses
  (anti-spam). Deux poses trop rapprochées du même joueur sont ignorées par le
  serveur.
- **R30** — **Fenêtre de tap** : `TAP_WINDOW_MS = 1500 ms`.
- **R31** — **Défi** : `DEFI_TIMEOUT_MS = 8000 ms` — si le défi n'est pas
  résolu dans ce délai, le challenger ramasse le tas (équivalent à l'échec
  R17).

---

## 8. Options (variantes)

Les options sont réglées **par l'hôte, à la création de la room**, et figées
pour toute la partie. Le serveur normalise les options reçues : les clés
inconnues sont ignorées, les valeurs non booléennes sont rejetées, les clés
manquantes prennent leur défaut.

| id | libellé | défaut | effet |
|---|---|---|---|
| `figuresPaient` | Pénalité figure | `true` | Les figures ouvrent un défi (R14). |
| `sandwich` | Sandwich | `true` | Déclencheur sandwich X-Y-X (R8). |
| `suite` | Suite | `true` | Déclencheur suite de 3 consécutifs (R9). |
| `mariage` | Mariage | `false` | Déclencheur Roi-Dame côte à côte (R10). |
| `topBottom` | Top-Bottom | `false` | Déclencheur dessus = dessous (R11). |
| `quatreMemes` | Quatre mêmes | `false` | Déclencheur 4 mêmes rangs en haut (R12). |
| `slapIn` | Slap-in | `true` | Réintégration des éliminés (R24). |
| `deuxJeux` | Deux jeux | `false` | Joue avec 2 paquets (64 cartes) (R3). |

- **R32** — Les 8 options ci-dessus sont les seules variantes cochables. La paire
  (R7) n'est **pas** une option : elle est toujours active, quelles que soient
  les options choisies.
