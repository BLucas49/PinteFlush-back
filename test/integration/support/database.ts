/**
 * Base PostgreSQL dédiée aux tests d'intégration : `<DB_NAME>_test` (ou TEST_DB_NAME),
 * sur le même serveur et avec les mêmes identifiants que l'API.
 * Créée si besoin, recréée à chaque lancement à partir de db/migrations, vidée avant chaque test.
 * À importer en premier : DB_NAME est redirigé avant que l'API ne lise sa configuration.
 */
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

dotenv.config({ quiet: true });

const testDbName =
  process.env.TEST_DB_NAME ?? `${process.env.DB_NAME ?? "pinteflush"}_test`;
// Garde-fou : la base est vidée à chaque test, jamais celle de dev ou de prod
if (!/^[a-z0-9_]+_test$/.test(testDbName)) {
  throw new Error(
    `Base de test refusée : "${testDbName}" (attendu : minuscules, suffixe _test)`,
  );
}
process.env.DB_NAME = testDbName;

const MIGRATIONS_DIR = path.resolve("db/migrations");

const clientFor = (database: string) =>
  new pg.Client({
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database,
  });

/** Partie "migrate:up" d'un fichier dbmate. */
const upSection = (file: string): string => {
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
  const start = sql.indexOf("-- migrate:up");
  const end = sql.indexOf("-- migrate:down");
  if (start === -1) throw new Error(`Migration sans "migrate:up" : ${file}`);
  return sql.slice(start, end === -1 ? undefined : end);
};

async function createAndMigrate(): Promise<void> {
  const admin = clientFor("postgres");
  await admin.connect();
  try {
    const exists = await admin.query(
      `SELECT 1 FROM pg_database WHERE datname = $1;`,
      [testDbName],
    );
    if (exists.rowCount === 0) {
      // Nom validé par l'expression ci-dessus : pas d'injection possible
      await admin.query(`CREATE DATABASE "${testDbName}";`);
    }
  } finally {
    await admin.end();
  }

  const client = clientFor(testDbName);
  await client.connect();
  try {
    await client.query(`DROP SCHEMA IF EXISTS public CASCADE;`);
    await client.query(`CREATE SCHEMA public;`);
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of files) await client.query(upSection(file));
  } finally {
    await client.end();
  }
}

let ready: Promise<void> | null = null;

/** Une seule fois par processus de test. */
export const prepareDatabase = (): Promise<void> =>
  (ready ??= createAndMigrate());

/** Requête directe sur la base de test (vérifications hors API). */
export async function query<T extends pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const client = clientFor(testDbName);
  await client.connect();
  try {
    return (await client.query<T>(sql, params)).rows;
  } finally {
    await client.end();
  }
}

/** Vide toutes les tables, entre deux tests. */
export async function resetDatabase(): Promise<void> {
  const tables = await query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public';`,
  );
  if (tables.length === 0) return;
  const list = tables.map((t) => `public."${t.tablename}"`).join(", ");
  await query(`TRUNCATE ${list} RESTART IDENTITY CASCADE;`);
}
