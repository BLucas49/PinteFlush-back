import { boot, ColyseusTestServer } from "@colyseus/testing";
import { prepareDatabase, resetDatabase } from "./database.js";
import { createServer } from "../../../src/server.js";

/** Port imposé par @colyseus/testing pour un serveur déjà construit. */
export const TEST_PORT = 2568;

let server: Promise<ColyseusTestServer> | null = null;

/**
 * Serveur complet (API + rooms) sur la base de test, démarré une fois par processus.
 * Arrêté à la fin de toutes les suites (hook racine ci-dessous).
 */
export const startTestServer = (): Promise<ColyseusTestServer> =>
  (server ??= prepareDatabase().then(() =>
    boot(createServer({ greet: false })),
  ));

/** À appeler dans un beforeEach : base vide et rooms fermées. */
export async function resetState(): Promise<void> {
  const colyseus = await startTestServer();
  await colyseus.cleanup();
  await resetDatabase();
}

after(async () => {
  if (server) await (await server).shutdown();
});
