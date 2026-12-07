import assert from "assert";
import { BadRequestError } from "../src/backend/core/types/errors.js";
import {
  FIELDS_DEFAULT_LIMIT,
  FIELDS_DEFAULT_RADIUS_KM,
  FIELDS_MAX_LIMIT,
  FIELDS_MAX_RADIUS_KM,
  parseFieldsQuery,
  parseLeaderboardTo,
} from "../src/backend/packages/leaderboard/dto.js";

describe("parseLeaderboardTo", () => {
  it("vaut 0 sans paramètre (top 10)", () => {
    assert.strictEqual(parseLeaderboardTo(undefined), 0);
  });

  it("accepte un entier positif ou nul", () => {
    assert.strictEqual(parseLeaderboardTo("0"), 0);
    assert.strictEqual(parseLeaderboardTo("10"), 10);
    assert.strictEqual(parseLeaderboardTo(" 20 "), 20);
  });

  it("refuse un nombre négatif, décimal ou du texte", () => {
    for (const value of ["-1", "1.5", "abc", "", "1e3"]) {
      assert.throws(() => parseLeaderboardTo(value), BadRequestError, value);
    }
  });

  it("refuse un paramètre répété", () => {
    assert.throws(() => parseLeaderboardTo(["0", "10"]), BadRequestError);
  });
});

describe("parseFieldsQuery", () => {
  it("applique les valeurs par défaut, sans filtre de distance", () => {
    assert.deepStrictEqual(parseFieldsQuery({}), {
      limit: FIELDS_DEFAULT_LIMIT,
      radiusKm: FIELDS_DEFAULT_RADIUS_KM,
      center: null,
    });
  });

  it("lit la limite, le rayon et le centre", () => {
    assert.deepStrictEqual(
      parseFieldsQuery({
        limit: "5",
        radius: "2.5",
        latitude: "47.2184",
        longitude: "-1.5536",
      }),
      {
        limit: 5,
        radiusKm: 2.5,
        center: { latitude: 47.2184, longitude: -1.5536 },
      },
    );
  });

  it("refuse une limite hors bornes ou décimale", () => {
    for (const limit of ["0", String(FIELDS_MAX_LIMIT + 1), "2.5", "x"]) {
      assert.throws(() => parseFieldsQuery({ limit }), BadRequestError, limit);
    }
  });

  it("refuse un rayon nul, négatif ou trop grand", () => {
    for (const radius of ["0", "-1", String(FIELDS_MAX_RADIUS_KM + 1)]) {
      assert.throws(
        () => parseFieldsQuery({ radius }),
        BadRequestError,
        radius,
      );
    }
  });

  it("exige latitude et longitude ensemble", () => {
    assert.throws(
      () => parseFieldsQuery({ latitude: "47.2" }),
      BadRequestError,
    );
    assert.throws(
      () => parseFieldsQuery({ longitude: "-1.5" }),
      BadRequestError,
    );
  });

  it("refuse des coordonnées hors bornes", () => {
    assert.throws(
      () => parseFieldsQuery({ latitude: "91", longitude: "0" }),
      BadRequestError,
    );
    assert.throws(
      () => parseFieldsQuery({ latitude: "0", longitude: "-181" }),
      BadRequestError,
    );
  });
});
