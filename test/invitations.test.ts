import assert from "assert";
import {
  isInviteToken,
  generateInviteToken,
} from "../src/backend/core/utils/invite.js";
import { parseJoinGameInput } from "../src/backend/packages/game/dto.js";
import { parseHistoryFilters } from "../src/backend/packages/history/dto.js";

const location = { latitude: 47.2184, longitude: -1.5536 };

describe("invitations", () => {
  it("génère des jetons au format attendu", () => {
    assert.ok(isInviteToken(generateInviteToken()));
    assert.ok(!isInviteToken("ABC234"));
  });

  it("exige un jeton et une position pour rejoindre", () => {
    assert.deepStrictEqual(
      parseJoinGameInput({ token: " abcd2345 ", location }),
      { token: "ABCD2345", location },
    );
    assert.throws(() => parseJoinGameInput({ token: "ABCD2345" }));
    assert.throws(() => parseJoinGameInput({ token: "ABC234", location }));
  });
});

describe("filtres de l'historique", () => {
  it("accepte les filtres facultatifs", () => {
    assert.deepStrictEqual(parseHistoryFilters(undefined, undefined), {
      result: null,
      opponentId: null,
    });
    assert.strictEqual(parseHistoryFilters("loss", undefined).result, "loss");
  });

  it("refuse une valeur inconnue", () => {
    assert.throws(() => parseHistoryFilters("draw", undefined));
    assert.throws(() => parseHistoryFilters(undefined, "bob"));
  });
});
