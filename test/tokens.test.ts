import assert from "assert";

// Avant le premier appel à getEnv (chargée une seule fois)
process.env.JWT_SECRET ??= "secret-de-test-suffisamment-long-pour-jwt";
for (const name of [
  "DB_USER",
  "DB_PASSWORD",
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
]) {
  process.env[name] ??= "test";
}

const {
  signAccessToken,
  signTableTicket,
  verifyAccessToken,
  verifyTableTicket,
} = await import("../src/backend/core/utils/tokens.js");

describe("tickets de table", () => {
  it("contient l'utilisateur et le code de la partie", () => {
    const token = signTableTicket({ userId: "user-1", code: "ABC234" });
    assert.deepStrictEqual(verifyTableTicket(token), {
      userId: "user-1",
      code: "ABC234",
    });
  });

  it("refuse un jeton absent, falsifié ou un access token", () => {
    const token = signTableTicket({ userId: "user-1", code: "ABC234" });
    for (const invalid of [
      undefined,
      "",
      `${token}x`,
      signAccessToken("user-1"),
    ]) {
      assert.strictEqual(verifyTableTicket(invalid), null);
    }
  });

  it("un ticket n'ouvre pas de session", () => {
    const token = signTableTicket({ userId: "user-1", code: "ABC234" });
    assert.strictEqual(verifyAccessToken(token), null);
    assert.strictEqual(verifyAccessToken(signAccessToken("user-1")), "user-1");
  });
});
