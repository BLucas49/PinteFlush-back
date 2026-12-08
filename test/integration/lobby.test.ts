import assert from "assert";
import { createGameWith, LOCATION, signUp } from "./support/api.js";
import { query } from "./support/database.js";
import { resetState, startTestServer } from "./support/server.js";

describe("API : lobby", () => {
  before(startTestServer);
  beforeEach(resetState);

  it("affiche les inscrits, l'hôte en premier, avec leur élo", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const code = await createGameWith(alice.api, [bob.api]);

    const lobby = await bob.api.get(`/auth/games/${code}`);
    assert.strictEqual(lobby.status, 200);
    assert.strictEqual(lobby.body.data.code, code);
    assert.strictEqual(lobby.body.data.players, 3);
    assert.deepStrictEqual(
      lobby.body.data.members.map(
        (m: { firstName: string; isCreator: boolean; elo: number }) => [
          m.firstName,
          m.isCreator,
          m.elo,
        ],
      ),
      [
        ["Alice", true, 500],
        ["Bob", false, 500],
      ],
    );
  });

  it("cache le lobby aux non-inscrits", async () => {
    const alice = await signUp("Alice");
    const mallory = await signUp("Mallory");
    const code = await createGameWith(alice.api, []);

    assert.strictEqual(
      (await mallory.api.get(`/auth/games/${code}`)).status,
      404,
    );
  });

  it("l'hôte qui part passe la main ; le dernier supprime la partie", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const code = await createGameWith(alice.api, [bob.api]);

    assert.strictEqual(
      (await alice.api.post(`/auth/games/${code}/leave`)).status,
      204,
    );
    const lobby = await bob.api.get(`/auth/games/${code}`);
    assert.deepStrictEqual(
      lobby.body.data.members.map(
        (m: { firstName: string; isCreator: boolean }) => [
          m.firstName,
          m.isCreator,
        ],
      ),
      [["Bob", true]],
    );

    assert.strictEqual(
      (await bob.api.post(`/auth/games/${code}/leave`)).status,
      204,
    );
    assert.deepStrictEqual(
      await query(`SELECT id FROM games WHERE code = $1;`, [code]),
      [],
    );
  });

  it("seul l'hôte lance, à 2 joueurs minimum ; le lobby est ensuite figé", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const solo = await createGameWith(alice.api, []);
    assert.strictEqual(
      (await alice.api.post(`/auth/games/${solo}/start`)).status,
      409,
    );

    const code = await createGameWith(alice.api, [bob.api]);
    assert.strictEqual(
      (await bob.api.post(`/auth/games/${code}/start`)).status,
      403,
    );

    const started = await alice.api.post(`/auth/games/${code}/start`);
    assert.strictEqual(started.status, 200);
    assert.ok(started.body.data.startedAt);

    // Plus d'invitation, d'arrivée ni de départ
    assert.strictEqual(
      (await alice.api.post(`/auth/games/${code}/invitations`)).status,
      409,
    );
    assert.strictEqual(
      (await bob.api.post(`/auth/games/${code}/leave`)).status,
      409,
    );
  });

  it("une invitation ne sert qu'une fois", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const carol = await signUp("Carol");
    const code = await createGameWith(alice.api, []);

    const invite = await alice.api.post(`/auth/games/${code}/invitations`);
    const join = (who: typeof bob) =>
      who.api.post("/auth/games/join", {
        token: invite.body.data.token,
        location: LOCATION,
      });
    assert.strictEqual((await join(bob)).status, 200);
    assert.strictEqual((await join(carol)).status, 410);
  });

  it("délivre un ticket de table aux inscrits d'une partie lancée", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const code = await createGameWith(alice.api, [bob.api]);

    assert.strictEqual(
      (await bob.api.post(`/auth/games/${code}/ticket`)).status,
      409,
    );
    await alice.api.post(`/auth/games/${code}/start`);
    const ticket = await bob.api.post(`/auth/games/${code}/ticket`);
    assert.strictEqual(ticket.status, 200);
    assert.strictEqual(typeof ticket.body.data.token, "string");
  });
});
