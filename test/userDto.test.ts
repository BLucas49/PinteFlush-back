import assert from "assert";
import { BadRequestError } from "../src/backend/core/types/errors.js";
import {
  BIO_MAX_LENGTH,
  parseAvatarInput,
  parseDeleteAccountInput,
  parseUpdateProfileInput,
} from "../src/backend/packages/user/dto.js";

describe("parseUpdateProfileInput", () => {
  it("ne garde que les champs fournis, nettoyés", () => {
    assert.deepStrictEqual(
      parseUpdateProfileInput({ firstName: "  Jean ", email: "A@B.FR" }),
      { firstName: "Jean", email: "a@b.fr" },
    );
  });

  it("transforme une bio vide ou null en null", () => {
    assert.deepStrictEqual(parseUpdateProfileInput({ bio: "   " }), {
      bio: null,
    });
    assert.deepStrictEqual(parseUpdateProfileInput({ bio: null }), {
      bio: null,
    });
  });

  it("refuse un corps sans champ modifiable", () => {
    assert.throws(() => parseUpdateProfileInput({}), BadRequestError);
    assert.throws(
      () => parseUpdateProfileInput({ elo: 3000 }),
      BadRequestError,
    );
  });

  it("refuse des valeurs invalides", () => {
    assert.throws(
      () => parseUpdateProfileInput({ firstName: "" }),
      BadRequestError,
    );
    assert.throws(
      () => parseUpdateProfileInput({ email: "pas-un-email" }),
      BadRequestError,
    );
    assert.throws(
      () => parseUpdateProfileInput({ bio: "x".repeat(BIO_MAX_LENGTH + 1) }),
      BadRequestError,
    );
  });
});

describe("parseAvatarInput", () => {
  it("détecte le type réel de l'image", () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const webp = Buffer.from("RIFF\x00\x00\x00\x00WEBPVP8 ", "latin1");

    assert.strictEqual(parseAvatarInput(jpeg).mimeType, "image/jpeg");
    assert.strictEqual(parseAvatarInput(png).mimeType, "image/png");
    assert.strictEqual(parseAvatarInput(webp).mimeType, "image/webp");
  });

  it("refuse un corps vide ou qui n'est pas une image", () => {
    assert.throws(() => parseAvatarInput(undefined), BadRequestError);
    assert.throws(() => parseAvatarInput(Buffer.alloc(0)), BadRequestError);
    assert.throws(
      () => parseAvatarInput(Buffer.from("<svg></svg>")),
      BadRequestError,
    );
  });
});

describe("parseDeleteAccountInput", () => {
  it("garde le mot de passe tel quel (espaces compris)", () => {
    assert.deepStrictEqual(
      parseDeleteAccountInput({ password: " mot de passe " }),
      {
        password: " mot de passe ",
      },
    );
  });

  it("refuse un mot de passe absent ou vide", () => {
    for (const body of [undefined, {}, { password: "" }, { password: 42 }]) {
      assert.throws(() => parseDeleteAccountInput(body), BadRequestError);
    }
  });
});
