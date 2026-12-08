import assert from "assert";
import { ApiClient, createGameWith, PASSWORD, signUp } from "./support/api.js";
import { query } from "./support/database.js";
import { resetState, startTestServer } from "./support/server.js";

describe("API : suppression du compte", () => {
  before(startTestServer);
  beforeEach(resetState);

  it("exige le bon mot de passe (403, pas 401)", async () => {
    const { api } = await signUp("Alice");

    const refused = await api.delete("/auth/user/me", { password: "faux" });
    assert.strictEqual(refused.status, 403);
    assert.strictEqual((await api.get("/auth/user/me")).status, 200);
  });

  it("supprime le compte et ferme la session", async () => {
    const { api, id, email } = await signUp("Alice");

    const deleted = await api.delete("/auth/user/me", { password: PASSWORD });
    assert.strictEqual(deleted.status, 204);
    assert.deepStrictEqual(deleted.clearedCookies.sort(), [
      "access_token",
      "refresh_token",
    ]);
    assert.deepStrictEqual(
      await query(`SELECT id FROM users WHERE id = $1;`, [id]),
      [],
    );
    assert.deepStrictEqual(
      await query(`SELECT id FROM sessions WHERE user_id = $1;`, [id]),
      [],
    );
    const login = await new ApiClient().post("/login", {
      email,
      password: PASSWORD,
    });
    assert.strictEqual(login.status, 401);
  });

  it("passe la main dans ses lobbies et supprime ceux où il était seul", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const shared = await createGameWith(alice.api, [bob.api]);
    const solo = await createGameWith(alice.api, []);

    await alice.api.delete("/auth/user/me", { password: PASSWORD });

    const lobby = await bob.api.get(`/auth/games/${shared}`);
    assert.deepStrictEqual(
      lobby.body.data.members.map(
        (m: { firstName: string; isCreator: boolean }) => [
          m.firstName,
          m.isCreator,
        ],
      ),
      [["Bob", true]],
    );
    assert.deepStrictEqual(
      await query(`SELECT id FROM games WHERE code = $1;`, [solo]),
      [],
    );
  });
});
