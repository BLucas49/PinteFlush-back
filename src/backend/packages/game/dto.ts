import { IResponse } from "../../core/base/Response.js";
import { BadRequestError } from "../../core/types/errors.js";
import { readString } from "../../core/utils/validation.js";
import {
  GAME_CODE_ALPHABET,
  GAME_CODE_LENGTH,
} from "../../core/utils/gameCode.js";
import { GAME_CONFIG } from "../../../rooms/GameRoom.js";

export const GAME_NAME_MAX_LENGTH = 50;
export const GAME_MIN_PLAYERS = 2;
export const GAME_MAX_PLAYERS = GAME_CONFIG.maxPlayers;

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface CreateGameInput {
  name: string;
  players: number;
  location: Coordinates;
}

export interface GameResponse extends IResponse {
  id: string;
  name: string;
  code: string;
  players: number;
  location: Coordinates;
  createdAt: Date;
  endedAt: Date | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const readCoordinate = (
  location: Record<string, unknown>,
  field: keyof Coordinates,
  limit: number,
): number => {
  const value = location[field];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new BadRequestError(
      `Le champ "location.${field}" doit être un nombre`,
    );
  }
  if (Math.abs(value) > limit) {
    throw new BadRequestError(
      `Le champ "location.${field}" doit être compris entre -${limit} et ${limit}`,
    );
  }
  return value;
};

export function parseCreateGameInput(body: unknown): CreateGameInput {
  if (!isRecord(body)) throw new BadRequestError();

  const name = readString(body, "name", { max: GAME_NAME_MAX_LENGTH });

  const { players } = body;
  if (
    typeof players !== "number" ||
    !Number.isInteger(players) ||
    players < GAME_MIN_PLAYERS ||
    players > GAME_MAX_PLAYERS
  ) {
    throw new BadRequestError(
      `Le champ "players" doit être un entier entre ${GAME_MIN_PLAYERS} et ${GAME_MAX_PLAYERS}`,
    );
  }

  const { location } = body;
  if (!isRecord(location)) {
    throw new BadRequestError(
      `Le champ "location" doit contenir "latitude" et "longitude"`,
    );
  }

  return {
    name,
    players,
    location: {
      latitude: readCoordinate(location, "latitude", 90),
      longitude: readCoordinate(location, "longitude", 180),
    },
  };
}

export interface JoinGameInput {
  code: string;
}

const GAME_CODE_REGEX = new RegExp(
  `^[${GAME_CODE_ALPHABET}]{${GAME_CODE_LENGTH}}$`,
);

export function parseJoinGameInput(body: unknown): JoinGameInput {
  const code = readString(body, "code", { max: 20 }).toUpperCase();
  if (!GAME_CODE_REGEX.test(code)) {
    throw new BadRequestError("Code de partie invalide");
  }
  return { code };
}
