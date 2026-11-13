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
   **défi** s'ouvre : le joueur suivant doit répondre (R14–R18). Par défaut (choix de Tom, 13 nov.),
   on peut taper pendant le défi (R18, option `claqueEnDefi`, désactivable) ; l'option
   `claqueEnDefi` les réactive.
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
  Dame côte à côte (`K-Q` ou `Q-K`) sur le dessus du tas. **Sans effet** quand
  les figures paient (R14) sans `claqueEnDefi` : un Roi ou une Dame ouvre ou
  relaie toujours un défi, pendant lequel rien ne se tape, donc Roi et Dame ne
  se suivent jamais hors défi (0 sur 6 000 parties simulées). Il ne vit que
  sans `figuresPaient`, ou avec `claqueEnDefi` (≈ 4 par partie à deux).
  `inertOptions()` le signale au client.
- **R11** — **Top-Bottom** (option `topBottom`, désactivé par défaut) : la carte
  du dessus du tas a le même rang que la carte du dessous (la première posée).
  Exige au moins 2 cartes dans le tas.
- **R12** — **Quatre mêmes** (option `quatreMemes`, désactivé par défaut) : les 4
  dernières cartes du tas ont le même rang (consécutives sur le dessus). Ce
  déclencheur implique toujours une paire (R7) sur les 2 dernières : l'option
  **n'ouvre aucune fenêtre** que la paire n'ouvre déjà, dès la deuxième carte.
  Elle ne change que l'**annonce** : quand plusieurs déclencheurs tombent
  ensemble, c'est le plus remarquable qui est annoncé (`primaryTrigger` :
  quatre mêmes, dessus-dessous, mariage, suite, sandwich, paire). Il faut pour
  cela que trois fenêtres de suite aient expiré : en pratique, presque jamais
  (0 sur 9 000 parties simulées avec l’option). `inertOptions()` le signale au client.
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
- **R18** — **Taper pendant un défi** dépend de l'option `claqueEnDefi`
  (activée par défaut depuis le 13 novembre, décision de Tom) :
  - **désactivée** (règle maison D5) : les déclencheurs ne sont pas évalués
    pendant un défi ; taper y est un faux tap (R21) ;
  - **activée** (usage courant) : chaque pose, défi compris, est évaluée. Un
    déclencheur ouvre la fenêtre **en gardant le défi en mémoire** : la claque
    gagnante ramasse le tas et **annule** le défi ; si personne ne tape, le
    défi **reprend** là où il en était (le challenger ramasse si le dernier
    essai a formé le déclencheur). Une paire de figures se tape.
  - Mesure (1 500 parties, joueurs modélisés) : activée, les fenêtres passent
    de 1,7 % à 15 % des poses, mais la partie médiane passe de 0,7 à 1,6 min à
    deux, de 1,1 à 4,8 min à quatre, de 1,4 à 13 min à huit.
- **R18 bis** — Un répondant qui n'a plus de carte fait **échouer le défi sur
  le champ** : le challenger ramasse dans le même pas (R17). Le défi saute les
  joueurs sans carte ; si plus personne ne peut répondre, le poseur de la
  figure ramasse aussitôt.

---

## 4. Tap — arbitrage et pénalités

- **R19** — **Arbitrage** : le gagnant est le tappeur au plus petit **score**,
  sa **réaction compensée** — de l'apparition de la carte chez lui à son doigt
  (R33). Le **retard** de chaque tappeur est son **écart de score au gagnant**,
  en millisecondes (`0` pour le gagnant). À score égal, le gagnant est **tiré
  au sort** (avant : le plus petit siège, donc l'hôte). Le serveur diffuse le
  verdict officiel à toute la table (`game:verdict`) et rend à chaque tappeur
  son issue (`outcome` : `gagne`, `double`, `trop-tard`, `faux-tap`, `ignore`,
  `refuse`).
- **R20** — **Trop tard** : taper après qu'un déclencheur a déjà été résolu
  (quelqu'un a gagné le tas) **n'est pas une faute** — le retard est enregistré
  mais **aucune carte n'est brûlée**. La main du tappeur reste intacte (D6).
- **R21** — **Faux tap** : taper sans déclencheur actif (fenêtre fermée, pas de
  déclencheur sur le tas) = la carte du dessus de la main du fautif va dans les
  **brûlées** (cartes opaques qui ne déclenchent rien). Si le fautif n'a plus de
  cartes après le burn, il est **éliminé** — lui seul, jamais un autre joueur
  (un challenger sans carte qui attend l'issue de son défi reste en lice).
  Un joueur qui ramasse un tas n'est jamais laissé éliminé.
- **R22** — **Fenêtre expirée** : si personne ne tape dans le délai (R30), le
  moteur ferme la fenêtre (`tap-window-expired`) : il marque d'abord les
  joueurs sans carte et termine la partie s'il ne reste qu'un joueur avec des
  cartes. Ensuite, selon l'option `suivantApresFenetre` (activée par
  défaut depuis le 13 novembre, décision de Tom) :
  - **désactivée** : le joueur qui a révélé le déclencheur pose d'office la
    carte suivante de sa main ; s'il n'en a plus, le joueur suivant qui a des
    cartes prend la main ;
  - **activée** (usage courant) : le joueur suivant qui a des cartes prend la
    main, sans pose d'office.
  Si la fenêtre s'était ouverte pendant un défi (R18 activée), le défi reprend.

---

## 5. Élimination et réintégration

- **R23** — **Élimination** : un joueur sans cartes est éliminé. Le jeu continue
  avec les autres. Un joueur éliminé ne peut ni poser ni taper hors déclencheur.
- **R24** — **Slap-in** (option `slapIn`, activée par défaut) : un joueur
  éliminé peut **réintégrer** en gagnant un tap, **seulement si au moins 2
  joueurs sont encore actifs**. En gagnant le tas, il récupère des cartes et
  n'est plus éliminé. À moins de 2 actifs, le slap-in est interdit (le duel à 2
  sans fin est évité).
- **R24 bis** — **Mort subite** (garde-fou de fin de partie, choix de Tom du
  13 novembre) : la **2 000ᵉ carte posée** de la partie (`MORT_SUBITE_POSES`,
  `rules.ts`) termine la partie, pose d'office comprise.
  - Le **plus gros paquet gagne**. Le tas et les cartes brûlées ne comptent
    pour personne. La carte du seuil n'ouvre ni défi ni fenêtre de tap.
  - **Égalité** : le sort départage, tiré du générateur de la table (graine de
    la partie et numéro de l'action) ; la partie se rejoue donc à l'identique.
    L'évènement `mort-subite` dit les paquets (`counts`) et si le sort a
    tranché (`tied`).
  - **Préavis** : à partir de 200 cartes du seuil (`MORT_SUBITE_PREAVIS`), un
    bandeau en haut du feutre annonce « Mort subite dans N cartes », puis « à la
    prochaine carte ». L'écran de fin dit « Mort subite : X l'emporte avec N
    cartes ».
  - Pourquoi : le slap-in (R24) défait presque chaque élimination (97 % dans
    les longues parties du fuzz serveur). À huit, le nombre de joueurs en lice
    reste autour de quatre ou cinq au lieu de descendre, et rien ne force la
    partie à finir. Fermer seulement les retours (essayé d'abord) laissait
    encore des fins de 35 min à 76 min.
  - Mesure, joueurs modélisés, défauts de Tom, 1 000 parties par taille (300
    avec Deux jeux) :

  | table | sans garde-fou | mort subite à 2 000 poses |
  |---|---|---|
  | 2 j., un jeu | médiane 1,5 min, max 12 | identique (aucune partie n'y arrive) |
  | 4 j., un jeu | médiane 5,2 min, p99 31, max 48 | médiane 5,2, max 26,5 ; 1,7 % finies par mort subite |
  | 8 j., un jeu | médiane 14 min, p99 81, max 160 ; 7 % au-delà de 4 000 poses | médiane 14, max 26,5 ; 28 % finies par mort subite |
  | 2 j., Deux jeux | médiane 7,3 min, max 66 | médiane 7,2, max 27 ; 4 % |
  | 4 j., Deux jeux | médiane 48 min, max 7 h 15 | médiane 26 min, max 27 ; 70 % |
  | 8 j., Deux jeux | médiane **8 h 15**, 4 % jamais finies (200 000 poses) | médiane 26 min, max 27 ; 98 % |

  Entre robots « correct » (vrai serveur, 300 parties) : à huit avec un jeu,
  médiane 20 min et 23 % de morts subites ; à quatre, aucune.
- **R25** — **Forfait** : un joueur peut déclarer forfait à tout moment. Ses
  cartes vont dans les **brûlées** (conservation, opaques — elles ne
  déclenchent rien). Il est éliminé.

---

## 6. Fin de partie

- **R26** — La partie se termine quand **un seul joueur** a encore des cartes.
  Il est déclaré **gagnant**. Au plus tard, elle se termine à la 2 000ᵉ carte
  posée, par mort subite (R24 bis).
- **R27** — **Revanche** : après une partie, les joueurs peuvent relancer une
  revanche dans la même room, avec les mêmes options ou de nouvelles. La room
  ne redescend pas au matchmaking.

---

## 7. Timing

Le moteur est pur et sans horloge : tout le timing est de la responsabilité du
serveur (arbitre temporel). Les durées vivent dans `packages/engine/src/pacing.ts`,
source unique partagée avec le client (durées d'affichage comprises : pose
160 ms, ramassage 260 ms + 8 ms par carte plafonné à 520 ms, etc.). Chaque
`game:event` porte son temps dans le récit du pas (`beat` : début, durée, tas,
brûlées et mains à ce moment-là) ; un robot attend la fin de ce récit avant de
poser.

- **R28** — **Tour** : `TURN_TIMEOUT_MS = 8000 ms` — si le joueur courant ne
  pose pas, une carte est posée automatiquement pour lui.
- **R29** — **Tempo minimum** : `TEMPO_MIN_MS = 400 ms` entre deux poses
  (anti-spam). Deux poses trop rapprochées du même joueur sont ignorées par le
  serveur.
- **R30** — **Fenêtre de tap** : `1500 ms` pour une paire, `1800 ms` pour les
  autres déclencheurs, plus longs à lire (`tapWindowMs`, `pacing.ts`).
  L'échéance publiée est la vraie ; le serveur garde la fenêtre ouverte
  `TAP_ARBITRATION_MS = 100 ms` de plus pour les taps partis à temps mais
  arrivés après — un tap parti après l'échéance est « trop tard », sans
  carte brûlée.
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
| `deuxJeux` | Deux jeux | `false` | Joue avec 2 paquets (64 cartes) (R3). Les parties durent bien plus longtemps. Avec les défauts du 13 novembre, médianes mesurées : 7 / 26 / 26 min à 2 / 4 / 8, contre 1,5 / 5 / 14 min avec un seul jeu ; à quatre et huit, la plupart finissent par mort subite (R24 bis). |
| `claqueEnDefi` | Claque en défi | `true` | Les déclencheurs comptent pendant un défi (R18). |
| `suivantApresFenetre` | Le suivant reprend | `true` | Après une fenêtre expirée, le joueur suivant pose (R22). |

- **R32** — Les 10 options ci-dessus sont les seules variantes cochables. La paire
  (R7) n'est **pas** une option : elle est toujours active, quelles que soient
  les options choisies.

---

## 9. Temps réel, présence et robots

Ces règles n'appartiennent pas au moteur (pur et sans horloge) mais au serveur,
seul arbitre temporel. Elles sont portées par le protocole
(`packages/engine/src/protocol.ts`) et vérifiées par les tests du serveur.

- **R33** — **Arbitrage compensé** : le premier tap *reçu* n'est pas le premier
  tap *parti*. Le client estime l'horloge du serveur (`clock:sync`, R39) et
  date son tap : `vu`, l'instant où la carte est devenue lisible chez lui, et
  `at`, celui du doigt. Le serveur observe `écoulé = réception − ouverture` et
  crédite l'écart `écoulé − (at − vu)` — réseau et affichage — jusqu'à une
  **allocation** : aller-retour du siège + 160 ms de vol + 60 ms, plafonnée à
  `TAP_MAX_OVERHEAD_MS = 300 ms`. Score = `max(100 ms, écoulé − crédit)`.
  **Garde-fou** : mentir sur `vu` et `at` ne rapporte jamais plus que
  l'allocation, et aucun score ne descend sous `TAP_MIN_REACTION_MS = 100 ms`.
  Un tap sans horodatage reçoit l'allocation de son siège. Le serveur tranche
  dès que plus personne ne peut passer devant (`ouverture + meilleur score +
  300 ms`) ; l'accusé publie ce temps de rétention (`waitedMs`). Mesuré :
  deux joueurs de même niveau, l'un en fibre (15 ms), l'autre en 4G (60 ms),
  gagnent chacun 50 % des claques (avant : le plus rapide du doigt perdait
  13 % de ses claques à cause du réseau).
- **R34** — **Horloge publiée** : toute charge utile d'état porte `serverNow` et
  l'**échéance armée** (`deadline`) — fin de fenêtre de tap (R30), pose d'office
  (R28) ou défi (R31) — exprimée dans l'horloge du serveur. Le client compare à
  `serverNow`, jamais à l'horloge de sa machine.
- **R35** — **Reprise de siège** : chaque joueur reçoit au `room:join` un
  **jeton secret**. Une coupure marque le siège **absent** (jamais libéré) et le
  rend réclamable par ce jeton pendant `RECONNECT_GRACE_MS = 60 000 ms`. Au
  salon, où personne n'a rien engagé, la place est rendue tout de suite. Un
  départ **volontaire** renonce au siège : le jeton est renouvelé.
- **R36** — **Suppléance** : passé le délai de reprise, un robot tient la place
  jusqu'à la fin de la partie — une table de huit ne s'arrête pas parce qu'un
  joueur a fermé son ordinateur. L'occupation par siège publie `standIn`, pour
  que ce soit dit et non subi.
- **R37** — **Robots serveur** : un robot est un siège de la table, pas un
  onglet. Il lit la même vue que tout le monde (`chooseAction`) et son tap passe
  par le même arbitrage compensé (R19, R33) : aucun passe-droit. Il joue comme
  un humain de son niveau (`server/src/timing.ts`) :
  - il voit la carte après un **aller réseau simulé** (8 à 150 ms, médiane
    30) et son **affichage** (vol de 160 ms + une image), réagit, et son tap
    repart par le réseau ;
  - réaction log-normale (σ 0,22) de médiane `debonnaire` 520 ms, `correct`
    390 ms, `sale` 310 ms sur une paire, plus lente sur un sandwich (×1,12) ou
    une suite (×1,25) ;
  - il **repère** chaque déclencheur avec une probabilité qui dépend de son
    niveau (paire 85 à 98 %, sandwich 60 à 90 %, suite 38 à 75 %). Éliminé,
    il guette le retour en jeu (R24), un peu moins bien (une fois
    sur cinq, il ne regarde pas). Avant le 13 novembre, `chooseAction` ne
    proposait la claque que sur une paire, et jamais à un éliminé : entre
    robots, la moitié des fenêtres expiraient sans claque ;
  - il fait de **rares faux taps** (0,25 à 0,6 % des poses, ×4 quand le tas
    ressemble à un déclencheur) ;
  - il **pose** à un rythme log-normal de médiane 600 / 700 / 850 ms, entre
    450 et 1 500 ms, 250 ms plus lent juste après une claque perdue, et
    attend la fin du récit du pas précédent.
  Mesuré (`equite-claque-apres.mts`) : un humain moyen (380 ms) gagne 57 %
  des claques contre un « correct » (avant : 4 %), 86 % contre un
  « débonnaire », 31 % contre un « sale ». `BATAILLOTOM_BOT_DELAY_MS` force un
  délai fixe, sans réseau ni erreur (tests).
- **R38** — **Tempo par joueur** : le tempo minimum (R29) se compte **par
  joueur**. Une pose avalée par le tempo est **dite** au joueur concerné
  (`notice`), jamais silencieuse.
- **R39** — **Battement de cœur et horloge** : le client envoie `clock:sync`
  (`{ c: son heure, r: son aller-retour }`) toutes les
  `HEARTBEAT_INTERVAL_MS = 2 000 ms` ; le serveur répond `{ c, s: son heure }`.
  Le client en tire son décalage d'horloge (échantillon au plus court
  aller-retour, sur les 8 derniers) et l'heure du serveur. Sans un mot du
  serveur pendant `HEARTBEAT_TIMEOUT_MS = 5 000 ms`, le client déclare la
  liaison perdue et se reconnecte ; le Worker ferme de même un client qui
  battait et s'est tu, et son siège passe absent (R35). Un serveur qui ignore
  `clock:sync` n'est jamais surveillé ; un client qui ne bat pas n'est jamais
  fermé pour son silence.
