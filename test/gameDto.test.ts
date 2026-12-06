import assert from "assert";
import { BadRequestError } from "../src/backend/core/types/errors.js";
import {
  GAME_CODE_ALPHABET,
  GAME_CODE_LENGTH,
  generateGameCode,
} from "../src/backend/core/utils/gameCode.js";
import {
  GAME_MAX_PLAYERS,
  GAME_NAME_MAX_LENGTH,
  parseCreateGameInput,
  parseGameCode,
  parseJoinGameInput,
} from "../src/backend/packages/game/dto.js";

const valid = {
  name: "  Soirée poker ",
  players: 2,
  location: { latitude: 47.2184, longitude: -1.5536 },
};

describe("parseCreateGameInput", () => {
  it("accepte une partie valide et nettoie le nom", () => {
    assert.deepStrictEqual(parseCreateGameInput(valid), {
      name: "Soirée poker",
      players: 2,
      location: { latitude: 47.2184, longitude: -1.5536 },
    });
  });

  it("refuse un nom vide ou trop long", () => {
    assert.throws(
      () => parseCreateGameInput({ ...valid, name: "  " }),
      BadRequestError,
    );
    assert.throws(
      () =>
        parseCreateGameInput({
          ...valid,
          name: "x".repeat(GAME_NAME_MAX_LENGTH + 1),
        }),
      BadRequestError,
    );
  });

  it("refuse un nombre de joueurs hors limites ou non entier", () => {
    for (const players of [1, GAME_MAX_PLAYERS + 1, 2.5, "3", undefined]) {
      assert.throws(
        () => parseCreateGameInput({ ...valid, players }),
        BadRequestError,
      );
    }
  });

  it("refuse une position absente ou invalide", () => {
    for (const location of [
      undefined,
      "47,-1",
      { latitude: 47 },
      { latitude: 91, longitude: 0 },
      { latitude: 0, longitude: -181 },
      { latitude: Number.NaN, longitude: 0 },
    ]) {
      assert.throws(
        () => parseCreateGameInput({ ...valid, location }),
        BadRequestError,
      );
    }
  });
});

describe("parseJoinGameInput", () => {
  it("normalise le code (espaces, minuscules)", () => {
    assert.deepStrictEqual(parseJoinGameInput({ code: " k7mpq2 " }), {
      code: "K7MPQ2",
    });
  });

  it("refuse un code absent, de mauvaise longueur ou avec des caractères exclus", () => {
    for (const code of [undefined, 123456, "", "K7MPQ", "K7MPQ23", "K7MPQ0"]) {
      assert.throws(() => parseJoinGameInput({ code }), BadRequestError);
    }
  });

  it("accepte tout code généré", () => {
    for (let i = 0; i < 100; i++) {
      const code = generateGameCode();
      assert.strictEqual(parseJoinGameInput({ code }).code, code);
    }
  });
});

describe("generateGameCode", () => {
  it("produit un code de la bonne longueur avec l'alphabet autorisé", () => {
    for (let i = 0; i < 100; i++) {
      const code = generateGameCode();
      assert.strictEqual(code.length, GAME_CODE_LENGTH);
      for (const char of code) assert.ok(GAME_CODE_ALPHABET.includes(char));
    }
  });
});

describe("parseGameCode", () => {
  it("normalise le code reçu dans l'URL", () => {
    assert.strictEqual(parseGameCode(" k7mpq2 "), "K7MPQ2");
  });

  it("refuse un code absent ou invalide", () => {
    for (const code of [undefined, null, 123456, "", "K7MPQ0", "K7MPQ23"]) {
      assert.throws(() => parseGameCode(code), BadRequestError);
    }
  });
});
