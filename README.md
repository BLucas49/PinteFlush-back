# PinteFlush-back

Backend pour le projet PinteFlush, une application de poker en réalité augmentée. M2 DevIoT, Ynov Nantes.

Serveur [Colyseus](https://docs.colyseus.io/) (temps réel) exposant aussi une API REST Express, adossée à une base PostgreSQL.

## Prérequis

- Node.js **22** ou plus
- Docker et Docker Compose (pour PostgreSQL)

## Installation

```bash
npm install
```

L'installation active automatiquement les hooks Git (Husky), voir [Contribuer](#contribuer).

### 1. Configuration

Copier `.env.example` en `.env` puis renseigner les valeurs :

```bash
cp .env.example .env
```

| Variable                                                  | Rôle                                                                                                |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_NAME` | Connexion à PostgreSQL (utilisées par l'API et par `docker compose`)                                |
| `DATABASE_URL`                                            | URL de connexion utilisée par `dbmate` pour les migrations. Doit correspondre aux valeurs ci-dessus |
| `JWT_SECRET`                                              | Secret de signature des access tokens, **32 caractères minimum**                                    |
| `ENV`                                                     | `production` active les cookies `Secure` (HTTPS uniquement)                                         |

Pour générer un `JWT_SECRET` :

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

> L'API refuse de démarrer si une variable obligatoire manque ou si `JWT_SECRET` est trop court.

### 2. Base de données

```bash
# Création du volume (une seule fois, il est déclaré "external" dans compose.yaml)
docker volume create pinte_flush_data

# Démarrage de PostgreSQL 18 sur le port 5432
docker compose up -d db

# Application des migrations
npm run db:migrate

# Données de test si vous souhaitez alimenter la base
npm run db:seed
```

> Si un pgsql est déjà lancé sur la machine cela peut bloquer les migrations

## Lancement

```bash
npm start
```

Le serveur démarre en mode watch sur **http://localhost:2567** (modifiable via la variable `PORT`) :

- API REST : `http://localhost:2567/api`
- Playground Colyseus : `http://localhost:2567/playground`

### Build de production

```bash
npm run build                 # compile dans build/
ENV=production node build/index.js
```

## Tout lancer avec Docker (API + base)

Il faut seulement le fichier `.env` et le volume `pinte_flush_data`.

```bash
docker compose up -d --build   # base, migrations, puis API sur http://localhost:2567
docker compose logs -f api     # suivre les logs du serveur
docker compose down            # tout arrêter (les données restent dans le volume)
```

- Après une modification du code, relancer avec `--build` : le conteneur ne se recharge pas tout seul.
- Arrêter d'abord `npm start`, qui utilise le même port (ou choisir un autre port avec la variable `API_PORT`).
- Les migrations construisent leur URL à partir de `DB_USER`, `DB_PASSWORD` et `DB_NAME` : éviter les caractères réservés aux URL (`@ : / ? #`) dans le mot de passe.

## Déroulement d'une partie

1. **Création** : l'hôte crée la partie (nom, nombre de places de 2 à 3, lieu). Elle reçoit un **code** à 6 caractères, qui sert aussi d'identifiant à la room Colyseus.
2. **Invitations** : un inscrit génère une invitation (jeton à usage unique, valable 2 min, partagée par QR code). Pour rejoindre, il faut être à **moins de 1 km** du lieu de la partie.
3. **Lobby** : les inscrits voient les joueurs (hôte en premier, avec leur élo). On peut quitter tant que la partie n'est pas lancée ; si l'hôte part, le joueur arrivé le plus tôt prend sa place, et le dernier à partir supprime la partie.
4. **Lancement** : l'hôte lance (2 inscrits minimum). Le lobby est alors figé : plus d'arrivée ni de départ.
5. **Table** : chaque joueur obtient un **ticket de table** (JWT valable 5 min) et se connecte à la room avec (`client.auth.token`, puis `joinOrCreate("game_room", { code })`). Seuls les inscrits sont acceptés, un siège par compte.
6. **Jeu** : la première main est distribuée quand tous les inscrits sont assis et prêts, ou après 60 s sans les absents (2 joueurs prêts minimum). Texas Hold'em, 1000 jetons de départ, blindes 10/20, 30 s par tour.
7. **Fin** : le classement est diffusé avec la variation d'élo, puis enregistré en une transaction (places, élo, fin de partie). Une room fermée en pleine partie clôt aussi la partie (joueurs encore en lice départagés par leurs jetons).

**Élo** : 500 au départ. Chaque partie compte comme un duel contre chacun des autres joueurs (K = 32 réparti entre les adversaires) : +16 / −16 pour un duel à élo égal, match nul entre joueurs éliminés ensemble.

### Messages de la room `game_room`

| Sens             | Message                 | Contenu                                          |
| ---------------- | ----------------------- | ------------------------------------------------ |
| client → serveur | `ready`                 | Joueur prêt (table placée en réalité augmentée)  |
| client → serveur | `fold`, `check`, `call` | Actions de jeu                                   |
| client → serveur | `raise`                 | `{ amount }` : mise totale visée sur le tour     |
| serveur → client | `hand`                  | `{ cards }` : mes deux cartes, à chaque main     |
| serveur → client | `showdown`              | Résultat de la main (gagnants, cartes dévoilées) |
| serveur → client | `gameOver`              | Classement final avec élo avant et variation     |
| serveur → client | `error`                 | `{ message }` : action refusée                   |

L'état partagé (`GameState`) contient la phase, le tableau, le pot, les mises, le joueur dont c'est le tour et les joueurs (jetons, mise, couché, tapis, éliminé…). Les cartes privées ne passent que par `hand`.

## API

Toutes les routes sont sous `/api`. Les réponses réussies ont la forme `{ success: true, data, message }`, les erreurs `{ success: false, error }`. L'authentification passe par deux cookies httpOnly : `access_token` (1 h) et `refresh_token` (rotation à chaque renouvellement).

| Méthode  | Route                                 | Rôle                                                                             |
| -------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| `POST`   | `/register`                           | Inscription (mot de passe de 20 caractères minimum)                              |
| `POST`   | `/login`                              | Connexion, pose les cookies                                                      |
| `POST`   | `/renew`                              | Nouvelle session à partir du refresh token                                       |
| `GET`    | `/avatars/:id`                        | Photo de profil (publique)                                                       |
| `POST`   | `/auth/logout`                        | Ferme toutes les sessions de l'utilisateur                                       |
| `GET`    | `/auth/user/me`                       | Mon profil                                                                       |
| `PATCH`  | `/auth/user/me`                       | Modifier nom, prénom, email, bio                                                 |
| `DELETE` | `/auth/user/me`                       | Supprimer mon compte (`{ password }`, 403 si incorrect)                          |
| `PUT`    | `/auth/user/me/avatar`                | Envoyer une photo (JPEG, PNG ou WebP en binaire, 2 Mo max)                       |
| `DELETE` | `/auth/user/me/avatar`                | Supprimer ma photo                                                               |
| `GET`    | `/auth/user/:id`                      | Profil public d'un joueur                                                        |
| `POST`   | `/auth/games`                         | Créer une partie (`{ name, players, location }`)                                 |
| `POST`   | `/auth/games/:code/invitations`       | Générer une invitation                                                           |
| `POST`   | `/auth/games/join`                    | Rejoindre (`{ token, location }`)                                                |
| `GET`    | `/auth/games/:code`                   | Lobby : partie et inscrits (réservé aux inscrits)                                |
| `POST`   | `/auth/games/:code/leave`             | Quitter le lobby                                                                 |
| `POST`   | `/auth/games/:code/start`             | Lancer la partie (hôte)                                                          |
| `POST`   | `/auth/games/:code/ticket`            | Ticket d'accès à la table                                                        |
| `GET`    | `/auth/history?to=&result=&opponent=` | Mes parties terminées, 5 par page (`result` : `win` ou `loss`)                   |
| `GET`    | `/auth/history/opponents`             | Les joueurs que j'ai affrontés                                                   |
| `GET`    | `/auth/history/:gameId`               | Détail d'une partie terminée                                                     |
| `GET`    | `/auth/leaderboard?to=`               | Classement par élo, 10 par page, avec ma position                                |
| `GET`    | `/auth/leaderboard/fields`            | Lieux des dernières parties (`limit`, `radius` ≤ 50 km, `latitude`, `longitude`) |

## Scripts

| Commande                                                                          | Description                                                                                         |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `npm start`                                                                       | Serveur en mode watch (`tsx`)                                                                       |
| `npm run build`                                                                   | Compilation TypeScript dans `build/`                                                                |
| `npm test`                                                                        | Tests unitaires (`test/*.test.ts`), sans base de données                                            |
| `npm run test:integration`                                                        | Tests d'intégration : API, base `<DB_NAME>_test` et rooms                                           |
| `npm run test:all`                                                                | Tests unitaires puis d'intégration                                                                  |
| `npm run test:coverage`                                                           | Tous les tests avec couverture (rapport dans `coverage/`)                                           |
| `npm run lint` / `lint:fix`                                                       | ESLint                                                                                              |
| `npm run format` / `format:check`                                                 | Prettier sur `src/`                                                                                 |
| `npm run db:new <nom>`                                                            | Crée un nouveau fichier de migration dans `db/migrations/`                                          |
| `npm run db:migrate`                                                              | Applique les migrations en attente                                                                  |
| `npm run db:rollback`                                                             | Annule la dernière migration                                                                        |
| `npm run db:seed`                                                                 | Alimente la base avec des données de démonstration                                                  |
| `npm run bots`                                                                    | Crée et lance une partie de test, puis y fait jouer 2 bots (serveur démarré)                        |
| `$env:INVITE_TOKEN="<invitation>"; $env:BOT_LOCATION="<lat>,<lng>"; npm run bots` | PowerShell : les bots rejoignent votre partie (invitation valable 2 min), à lancer ensuite par vous |

## Structure

```
src/
├── index.ts               # Point d'entrée (listen Colyseus)
├── app.config.ts          # Serveur lu par @colyseus/tools
├── server.ts              # createServer() : rooms + API Express (partagé avec les tests)
├── rooms/
│   ├── GameRoom.ts        # Room "game_room" : accès par ticket, déroulement, résultats
│   ├── elo.ts             # Calcul de l'élo
│   ├── poker/             # Moteur de Texas Hold'em (table, mains, pots, cartes)
│   └── schema/            # État synchronisé avec les clients
└── backend/
    ├── core/              # Base (Controller, Service, Repository…), config, middlewares, utils
    ├── db/                # Modèles et repositories (Users, Sessions, Games, UserAvatars)
    ├── packages/          # Modules métier : routes / controller / service / dto
    │   ├── auth/
    │   ├── user/
    │   ├── game/          # Création, invitations, lobby, lancement, tickets
    │   ├── history/
    │   └── leaderboard/
    └── routes/            # Routeurs publics et protégés
db/
├── migrations/            # Migrations SQL (dbmate)
└── seeds/                 # Données de démonstration
test/
├── *.test.ts              # Tests unitaires (sans base)
├── integration/           # Tests d'intégration (API + PostgreSQL + rooms)
└── support/               # Réglages communs (sortie des tests)
loadtest/                  # Bots de test
```

## Contribuer

### Convention de commit

Le hook `commit-msg` impose le format :

```
FEATURE - description
```

- `FEATURE` en MAJUSCULES (lettres, `_` ou `-`), par exemple `TECH`, `AUTH`, `GAME`
- description de 7 à 60 caractères

Exemple : `TECH - Mise en place de l'api`

### Tests

```bash
npm test                      # unitaires : moteur de poker, room (base simulée), élo, validations
docker compose up -d db       # PostgreSQL requis pour la suite
npm run test:integration      # API, base et rooms de bout en bout
npm run test:coverage         # tout, avec couverture (coverage/index.html)
```

- Les tests d'intégration créent la base `<DB_NAME>_test` (ou `TEST_DB_NAME`) si besoin, la recréent à chaque lancement depuis `db/migrations` et la vident avant chaque test. Ils refusent toute base dont le nom ne finit pas par `_test` : la base de dev n'est jamais touchée.
- La sortie est épurée (logs de la room, avertissements attendus) : `TEST_VERBOSE=1` réaffiche tout.

### Hooks et CI

- **pre-commit** : lance `npm run format` (Prettier). Pensez à re-stager les fichiers reformatés.
- **CI** (GitHub Actions, sur les pull requests vers `dev`) : `lint`, `format:check`, `build`, puis tous les tests avec couverture sur un PostgreSQL 18 de service. Le résumé de couverture s'affiche dans la page du job, le rapport complet est téléchargeable (artefact `coverage`).
