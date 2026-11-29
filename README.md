# PinteFlush-back

Backend pour le projet PinteFlush, une application de poker en réalité augmentée. M2 DevIoT, Ynov Nantes

# Initialisation

0. Configuration : copier `.env.example` en `.env` et renseigner les valeurs (`JWT_SECRET` : 32 caractères minimum). L'API refuse de démarrer si une variable manque.

1. Création du volume db

```bash
docker volume create pinte_flush_data
```

2. Création db

```bash
docker compose up -d
```

3. Lancement des migrations

```bash
npm run db:migrate
```

4. Installation des dépendances et lancement du serveur (rechargement automatique)

```bash
npm install
npm start
```

L'API et la room Colyseus écoutent sur `http://localhost:2567`.

## Commandes utiles

| Commande                | Description                                              |
| ----------------------- | -------------------------------------------------------- |
| `npm start`             | Lance le serveur en mode watch (`tsx`)                   |
| `npm run build`         | Compile le projet dans `build/`                          |
| `npm test`              | Lance les tests (mocha)                                  |
| `npm run lint`          | Vérifie le code avec ESLint (`lint:fix` pour corriger)   |
| `npm run format`        | Formate le code avec Prettier (`format:check` pour vérifier) |
| `npm run db:new <nom>`  | Crée une nouvelle migration                              |
| `npm run db:migrate`    | Applique les migrations                                  |
| `npm run db:rollback`   | Annule la dernière migration                             |
| `npm run bots`          | Lance 2 bots de test sur `game_room`                     |
| `npm run loadtest`      | Lance 3 clients de test sur `game_room`                  |

## Dépannage

- `password authentication failed for user "dev"` : vérifier qu'aucun autre PostgreSQL (ex. service Windows `postgresql-x64-14`) n'écoute sur le port 5432. `POSTGRES_USER` et `POSTGRES_PASSWORD` ne sont pris en compte qu'à la première initialisation du volume : si `DB_USER`/`DB_PASSWORD` ont changé, recréer le volume (`docker compose down`, `docker volume rm pinte_flush_data`, puis reprendre l'initialisation à l'étape 1). Cela supprime les données.

# API

Toutes les réponses suivent le format `{ success: true, data }` ou `{ success: false, error }`.
L'authentification passe par des cookies httpOnly : `access_token` (JWT, 1h) et `refresh_token` (opaque, 24 semaines, à usage unique, envoyé uniquement sur `/api/renew`).

| Méthode | Route                 | Auth | Description                                             |
| ------- | --------------------- | ---- | ------------------------------------------------------- |
| POST    | `/api/register`       | non  | `{ email, password, firstName, lastName }` → 201 `{ id }` |
| POST    | `/api/login`          | non  | `{ email, password }` → pose les cookies                |
| POST    | `/api/renew`          | non  | Renouvelle les deux cookies (rotation du refresh token) |
| POST    | `/api/auth/logout`    | oui  | Révoque toutes les sessions de l'utilisateur            |
| GET     | `/api/auth/user/me`   | oui  | Profil complet de l'utilisateur connecté                |
| GET     | `/api/auth/user/:id`  | oui  | Profil public (sans email, sauf pour soi-même)          |

`/login`, `/register` et `/renew` sont limités par IP (respectivement 10, 5 et 30 requêtes / 15 min).

# Room de jeu `game_room`

Texas Hold'em No Limit, 2 à 3 joueurs (Colyseus, `ws://<hôte>:2567`). Pas d'authentification pour l'instant : le nom est passé en option `{ name }` au join. La room se verrouille dès que la partie démarre.

Paramètres (`GAME_CONFIG` dans `src/rooms/GameRoom.ts`) : 1000 jetons de départ, blindes 10/20, 30 s par tour (check si possible, sinon couché à l'expiration), 5 s entre deux mains, 30 s pour se reconnecter.

L'état synchronisé est décrit dans `src/rooms/schema/GameState.ts`. Les cartes sont encodées sur 2 caractères (`As`, `Td`, `2c`).

| Sens              | Message                 | Charge utile                                 |
| ----------------- | ----------------------- | -------------------------------------------- |
| client → serveur  | `ready`                 | —                                            |
| client → serveur  | `fold`, `check`, `call` | —                                            |
| client → serveur  | `raise`                 | `{ amount }` : mise totale visée sur le tour |
| serveur → client  | `hand`                  | `{ cards }` : cartes privées du joueur       |
| serveur → clients | `showdown`              | gagnants, mains dévoilées, joueurs éliminés  |
| serveur → clients | `gameOver`              | classement `[{ id, name, place }]`           |
| serveur → client  | `error`                 | `{ message }` : action refusée               |

La logique de jeu (`src/rooms/poker/`) ne dépend pas de Colyseus et est testée séparément (`npm test`).
