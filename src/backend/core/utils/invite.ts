import { randomInt } from "crypto";
import { GAME_CODE_ALPHABET } from "./gameCode.js";

/** Jeton d'invitation : lisible et saisissable à la main, mais plus long qu'un code de partie. */
export const INVITE_TOKEN_LENGTH = 8;

/** Durée de validité d'une invitation. */
export const INVITE_TTL_MS = 2 * 60 * 1000;

export function generateInviteToken(): string {
  let token = "";
  for (let i = 0; i < INVITE_TOKEN_LENGTH; i++) {
    token += GAME_CODE_ALPHABET[randomInt(GAME_CODE_ALPHABET.length)];
  }
  return token;
}

const INVITE_TOKEN_REGEX = new RegExp(
  `^[${GAME_CODE_ALPHABET}]{${INVITE_TOKEN_LENGTH}}$`,
);

export const isInviteToken = (token: unknown): token is string =>
  typeof token === "string" && INVITE_TOKEN_REGEX.test(token);
