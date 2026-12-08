import assert from "assert";
import { GameRoom, RankingEntry } from "../../src/rooms/GameRoom.js";
import { Card, createDeck } from "../../src/rooms/poker/cards.js";
import { ApiClient, createGameWith, signUp } from "./support/api.js";
import { query } from "./support/database.js";
import { resetState, startTestServer } from "./support/server.js";

/** Tête-à-tête : As-As pour le non-donneur (2e assis), Rois pour le donneur. */
const stackedDeck = () => {
  const top = "As Ah Kd Kc 2c 7d 9h Js 3d".split(" ") as Card[];
  return [...top, ...createDeck().filter((c) => !top.includes(c))];
};

const waitFor = async (check: () => Promise<boolean>, timeoutMs = 3000) => {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("Condition non atteinte");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

describe("Partie complète : lobby, table, résultats en base", () => {
  before(startTestServer);
  beforeEach(resetState);

  it("enregistre le classement et met à jour l'élo", async () => {
    const colyseus = await startTestServer();
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const code = await createGameWith(alice.api, [bob.api], 2);
    assert.strictEqual(
      (await alice.api.post(`/auth/games/${code}/start`)).status,
      200,
    );

    const ticket = async (api: ApiClient) =>
      (await api.post(`/auth/games/${code}/ticket`)).body.data.token as string;
    const aliceTicket = await ticket(alice.api);
    const bobTicket = await ticket(bob.api);

    // Paquet imposé : la room est créée côté serveur, comme le ferait le premier joinOrCreate
    const room = await colyseus.createRoom<GameRoom>("game_room", {
      code,
      deckFactory: stackedDeck,
    });
    colyseus.sdk.auth.token = aliceTicket;
    const aliceTable = await colyseus.connectTo(room, { code });
    colyseus.sdk.auth.token = bobTicket;
    const bobTable = await colyseus.connectTo(room, { code });

    aliceTable.send("ready");
    bobTable.send("ready");
    await waitFor(async () => room.state.phase === "preflop");

    const gameOver = aliceTable.waitForMessage("gameOver");
    aliceTable.send("raise", { amount: 1000 });
    await room.waitForNextPatch();
    bobTable.send("call");
    const ranking: RankingEntry[] = await gameOver;

    assert.deepStrictEqual(
      ranking.map((r) => [r.userId, r.place, r.eloDelta]),
      [
        [bob.id, 1, 16],
        [alice.id, 2, -16],
      ],
    );

    // Enregistrement asynchrone : partie close, places et élo en base
    await waitFor(async () => {
      const [game] = await query<{ ended_at: Date | null }>(
        `SELECT ended_at FROM games WHERE code = $1;`,
        [code],
      );
      return game.ended_at !== null;
    });
    const results = await query<{
      first_name: string;
      finished_place: number;
      elo_delta: number;
      elo: number;
    }>(
      `SELECT u.first_name, ug.finished_place, ug.elo_delta, u.elo
       FROM users_games ug JOIN users u ON u.id = ug.user_id
       JOIN games g ON g.id = ug.game_id
       WHERE g.code = $1 ORDER BY ug.finished_place;`,
      [code],
    );
    assert.deepStrictEqual(
      results.map((r) => [r.first_name, r.finished_place, r.elo_delta, r.elo]),
      [
        ["Bob", 1, 16, 516],
        ["Alice", 2, -16, 484],
      ],
    );
    const me = await bob.api.get("/auth/user/me");
    assert.strictEqual(me.body.data.elo, 516);

    // Partie terminée : plus de ticket
    assert.strictEqual(
      (await bob.api.post(`/auth/games/${code}/ticket`)).status,
      409,
    );
  });

  it("refuse à la table un ticket d'un autre joueur ou d'une autre partie", async () => {
    const colyseus = await startTestServer();
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const code = await createGameWith(alice.api, [bob.api], 2);
    await alice.api.post(`/auth/games/${code}/start`);
    const other = await createGameWith(alice.api, [bob.api], 2);
    await alice.api.post(`/auth/games/${other}/start`);

    const otherTicket = (await alice.api.post(`/auth/games/${other}/ticket`))
      .body.data.token;
    colyseus.sdk.auth.token = otherTicket;
    await assert.rejects(colyseus.sdk.joinOrCreate("game_room", { code }));
    colyseus.sdk.auth.token = "jeton-invalide";
    await assert.rejects(colyseus.sdk.joinOrCreate("game_room", { code }));
  });
});
