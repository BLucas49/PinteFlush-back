/**
 * Données de développement : joueurs classés et parties terminées autour de Nantes.
 * Idempotent : relancer le script ne duplique rien (emails et codes uniques).
 * Usage : npm run db:seed (lit la connexion dans .env, comme l'API).
 */
import dotenv from "dotenv";
import pg from "pg";
import { hashPassword } from "../../src/backend/core/utils/pwd.js";

dotenv.config({ quiet: true });

/** Mot de passe commun à tous les comptes du seed (20 caractères minimum, comme à l'inscription). */
const SEED_PASSWORD = "pinteflush-seed-password";
const SEED_EMAIL_DOMAIN = "seed.pinteflush.dev";

const FIRST_NAMES = [
  "Alex",
  "Sarah",
  "Hugo",
  "Julien",
  "Emma",
  "Léa",
  "Nathan",
  "Chloé",
  "Lucas",
  "Inès",
  "Louis",
  "Manon",
  "Gabriel",
  "Camille",
  "Arthur",
  "Jade",
  "Raphaël",
  "Lina",
  "Jules",
  "Zoé",
  "Adam",
  "Rose",
  "Paul",
  "Anna",
  "Tom",
];
const LAST_NAMES = [
  "Martin",
  "Chen",
  "Bernard",
  "Dupont",
  "Laurent",
  "Moreau",
  "Petit",
  "Roux",
  "Fournier",
  "Girard",
  "Bonnet",
  "Dupuis",
  "Lambert",
  "Fontaine",
  "Rousseau",
  "Vincent",
  "Muller",
  "Lefèvre",
  "Faure",
  "André",
  "Mercier",
  "Blanc",
  "Guérin",
  "Boyer",
  "Garnier",
];

/** Lieux de jeu : x = longitude, y = latitude. Distances depuis le centre de Nantes (47.2184, -1.5536). */
const PLACES = [
  { name: "Le Monday Club", lng: -1.556, lat: 47.2205, games: 3 }, // ~0,3 km
  { name: "Chez Sarah", lng: -1.548, lat: 47.216, games: 2 }, // ~0,5 km
  { name: "Le Ponton", lng: -1.559, lat: 47.213, games: 1 }, // ~0,7 km
  { name: "Trentemoult", lng: -1.576, lat: 47.194, games: 1 }, // ~3,2 km
  { name: "Rezé Centre", lng: -1.55, lat: 47.18, games: 1 }, // ~4,3 km
  // Treillières (44119), centre du bourg (47.3317, -1.6197) : dans le rayon de 1 km de la carte
  { name: "Le Bar du Bourg", lng: -1.619, lat: 47.332, games: 3 }, // ~0,1 km
  { name: "Chez Thomas", lng: -1.623, lat: 47.3355, games: 2 }, // ~0,5 km
  { name: "La Grande Haie", lng: -1.615, lat: 47.327, games: 1 }, // ~0,6 km
];

/**
 * Codes au format de gameCode.ts (alphabet sans 0/O/1/I/L) : SEEDA2 … SEEDK2, puis SEEDA3…
 * Les 10 premiers restent identiques pour que le seed reste rejouable sur une base existante.
 */
const CODE_LETTERS = "ABCDEFGHJK";
const CODE_DIGITS = "23456789";
const gameCode = (index: number) =>
  `SEED${CODE_LETTERS[index % CODE_LETTERS.length]}${CODE_DIGITS[Math.floor(index / CODE_LETTERS.length)]}`;

const ELO_DELTAS_BY_PLACE = [16, 0, -16];

async function seed() {
  const client = new pg.Client({
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
  });
  await client.connect();

  try {
    await client.query("BEGIN");
    const password = await hashPassword(SEED_PASSWORD);

    // Joueurs : élo décroissant de 900 à 420, avec deux ex aequo pour tester le rang partagé
    const userIds: string[] = [];
    for (let i = 0; i < FIRST_NAMES.length; i++) {
      const elo = i === 3 ? 900 - 2 * 20 : 900 - i * 20;
      const email = `joueur${String(i + 1).padStart(2, "0")}@${SEED_EMAIL_DOMAIN}`;
      const result = await client.query<{ id: string }>(
        `INSERT INTO users (email, first_name, last_name, password, elo)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (email) DO UPDATE SET elo = EXCLUDED.elo, password = EXCLUDED.password
         RETURNING id;`,
        [email, FIRST_NAMES[i], LAST_NAMES[i], password, elo],
      );
      userIds.push(result.rows[0].id);
    }

    // Parties terminées, la plus récente en premier ; 3 joueurs par partie
    let gameIndex = 0;
    for (const place of PLACES) {
      for (let g = 0; g < place.games; g++, gameIndex++) {
        const game = await client.query<{ id: string }>(
          `INSERT INTO games (name, code, players, location, created_at, started_at, ended_at)
           VALUES ($1, $2, 3, point($3, $4),
                   now() - make_interval(days => $5, hours => 2),
                   now() - make_interval(days => $5, hours => 2),
                   now() - make_interval(days => $5))
           ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
           RETURNING id;`,
          [place.name, gameCode(gameIndex), place.lng, place.lat, gameIndex],
        );

        // Rejouable : on remplace les joueurs d'une partie déjà seedée
        await client.query(`DELETE FROM users_games WHERE game_id = $1;`, [
          game.rows[0].id,
        ]);

        // joueur01 est de toutes les parties (historique paginé), à une place qui tourne
        const others = userIds.slice(1);
        const players = [
          others[(gameIndex * 2) % others.length],
          others[(gameIndex * 2 + 1) % others.length],
        ];
        players.splice(gameIndex % 3, 0, userIds[0]);
        for (let p = 0; p < 3; p++) {
          const userId = players[p];
          await client.query(
            `INSERT INTO users_games (is_creator, finished_place, elo_delta, user_id, game_id)
             VALUES ($1, $2, $3, $4, $5);`,
            [p === 0, p + 1, ELO_DELTAS_BY_PLACE[p], userId, game.rows[0].id],
          );
        }
      }
    }

    await client.query("COMMIT");
    console.log(
      `✅ Seed : ${userIds.length} joueurs, ${gameIndex} parties. ` +
        `Connexion : joueur01@${SEED_EMAIL_DOMAIN} … joueur${userIds.length}@${SEED_EMAIL_DOMAIN}, ` +
        `mot de passe « ${SEED_PASSWORD} »`,
    );
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

seed().catch((error: unknown) => {
  console.error("❌ Seed échoué :", error);
  process.exit(1);
});
