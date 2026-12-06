import { randomInt } from "crypto";

export const GAME_CODE_LENGTH = 6;

/** Sans 0/O ni 1/I/L, faciles à confondre quand on dicte ou recopie le code. */
export const GAME_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generateGameCode(): string {
  let code = "";
  for (let i = 0; i < GAME_CODE_LENGTH; i++) {
    code += GAME_CODE_ALPHABET[randomInt(GAME_CODE_ALPHABET.length)];
  }
  return code;
}

const GAME_CODE_REGEX = new RegExp(
  `^[${GAME_CODE_ALPHABET}]{${GAME_CODE_LENGTH}}$`,
);

/** Code au format attendu (déjà normalisé : majuscules, sans espaces). */
export const isGameCode = (code: unknown): code is string =>
  typeof code === "string" && GAME_CODE_REGEX.test(code);
