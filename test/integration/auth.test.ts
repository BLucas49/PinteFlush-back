import assert from "assert";
import { ApiClient, PASSWORD, signUp } from "./support/api.js";
import { resetState, startTestServer } from "./support/server.js";

describe("API : authentification", () => {
  before(startTestServer);
  beforeEach(resetState);

  it("inscrit, connecte et identifie l'utilisateur par cookie", async () => {
    const { api, id, email } = await signUp("Alice");

    assert.ok(api.cookies.has("access_token"));
    assert.ok(api.cookies.has("refresh_token"));
    const me = await api.get("/auth/user/me");
    assert.strictEqual(me.status, 200);
    assert.strictEqual(me.body.data.id, id);
    assert.strictEqual(me.body.data.email, email);
    assert.strictEqual(me.body.data.elo, 500);
  });

  it("refuse un email déjà inscrit", async () => {
    const { email } = await signUp("Alice");
    const again = await new ApiClient().post("/register", {
      email,
      password: PASSWORD,
      firstName: "Autre",
      lastName: "Test",
    });
    assert.strictEqual(again.status, 409);
  });

  it("refuse un mauvais mot de passe et un accès sans session", async () => {
    const { email } = await signUp("Alice");
    const anonymous = new ApiClient();

    const login = await anonymous.post("/login", {
      email,
      password: `${PASSWORD}x`,
    });
    assert.strictEqual(login.status, 401);
    assert.strictEqual((await anonymous.get("/auth/user/me")).status, 401);
  });

  it("renouvelle la session une seule fois par refresh token", async () => {
    const { api } = await signUp("Alice");
    const oldRefresh = api.cookies.get("refresh_token");

    const renewed = await api.post("/renew");
    assert.strictEqual(renewed.status, 204);
    assert.notStrictEqual(api.cookies.get("refresh_token"), oldRefresh);

    // Rejouer l'ancien refresh token est refusé (rotation)
    const replay = new ApiClient();
    replay.cookies.set("refresh_token", oldRefresh!);
    assert.strictEqual((await replay.post("/renew")).status, 401);
  });

  it("la déconnexion ferme toutes les sessions", async () => {
    const { api, email } = await signUp("Alice");
    const otherDevice = new ApiClient();
    await otherDevice.post("/login", { email, password: PASSWORD });

    const logout = await api.post("/auth/logout");
    assert.strictEqual(logout.status, 204);
    assert.deepStrictEqual(logout.clearedCookies.sort(), [
      "access_token",
      "refresh_token",
    ]);
    // L'autre appareil garde son access token jusqu'à expiration, mais ne peut plus renouveler
    assert.strictEqual((await otherDevice.post("/renew")).status, 401);
  });
});
