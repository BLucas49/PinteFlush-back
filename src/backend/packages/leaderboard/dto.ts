import { IResponse } from "../../core/base/Response.js";
import { BadRequestError } from "../../core/types/errors.js";
import { PlayingFieldsFilter } from "../../db/Games/Games.model.js";
import { Coordinates } from "../game/dto.js";

export const LEADERBOARD_PAGE_SIZE = 10;

export const FIELDS_DEFAULT_LIMIT = 10;
export const FIELDS_MAX_LIMIT = 50;
export const FIELDS_DEFAULT_RADIUS_KM = 1;
export const FIELDS_MAX_RADIUS_KM = 50;

export interface LeaderboardEntry extends IResponse {
  id: string;
  rank: number;
  firstName: string;
  lastName: string;
  elo: number;
  gamesPlayed: number;
  avatarUrl: string | null;
}

export interface LeaderboardPageResponse extends IResponse {
  players: LeaderboardEntry[];
  me: LeaderboardEntry | null;
  total: number;
  /** Valeur de `to` pour la page suivante, null s'il n'y en a plus. */
  nextTo: number | null;
}

export interface PlayingFieldResponse extends IResponse {
  id: string;
  name: string;
  location: Coordinates;
  gamesCount: number;
}

const INTEGER_REGEX = /^\d+$/;
const NUMBER_REGEX = /^-?\d+(\.\d+)?$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Paramètre de query présent mais pas une simple chaîne (ex. ?to=1&to=2) : invalide. */
const readQueryString = (value: unknown, field: string): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new BadRequestError(`Le paramètre "${field}" est invalide`);
  }
  return value.trim();
};

export function parseLeaderboardTo(raw: unknown): number {
  const value = readQueryString(raw, "to");
  if (value === undefined) return 0;

  const to = Number(value);
  if (!INTEGER_REGEX.test(value) || !Number.isSafeInteger(to)) {
    throw new BadRequestError(
      `Le paramètre "to" doit être un entier positif ou nul`,
    );
  }
  return to;
}

const readNumber = (
  query: Record<string, unknown>,
  field: string,
): number | undefined => {
  const value = readQueryString(query[field], field);
  if (value === undefined) return undefined;

  const number = Number(value);
  if (!NUMBER_REGEX.test(value) || !Number.isFinite(number)) {
    throw new BadRequestError(`Le paramètre "${field}" doit être un nombre`);
  }
  return number;
};

const readCoordinate = (
  query: Record<string, unknown>,
  field: keyof Coordinates,
  limit: number,
): number | undefined => {
  const value = readNumber(query, field);
  if (value !== undefined && Math.abs(value) > limit) {
    throw new BadRequestError(
      `Le paramètre "${field}" doit être compris entre -${limit} et ${limit}`,
    );
  }
  return value;
};

/**
 * `?limit=10&radius=1&latitude=…&longitude=…`
 * - limit : nombre de dernières parties terminées prises en compte (1 à 50, 10 par défaut)
 * - radius : rayon en km autour du centre (> 0, 50 max, 1 par défaut)
 * - latitude + longitude : centre du rayon, ensemble ; sans eux, pas de filtre de distance
 */
export function parseFieldsQuery(query: unknown): PlayingFieldsFilter {
  const params = isRecord(query) ? query : {};

  const limit = readNumber(params, "limit") ?? FIELDS_DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > FIELDS_MAX_LIMIT) {
    throw new BadRequestError(
      `Le paramètre "limit" doit être un entier entre 1 et ${FIELDS_MAX_LIMIT}`,
    );
  }

  const radiusKm = readNumber(params, "radius") ?? FIELDS_DEFAULT_RADIUS_KM;
  if (radiusKm <= 0 || radiusKm > FIELDS_MAX_RADIUS_KM) {
    throw new BadRequestError(
      `Le paramètre "radius" doit être compris entre 0 (exclu) et ${FIELDS_MAX_RADIUS_KM} km`,
    );
  }

  const latitude = readCoordinate(params, "latitude", 90);
  const longitude = readCoordinate(params, "longitude", 180);
  if ((latitude === undefined) !== (longitude === undefined)) {
    throw new BadRequestError(
      `Les paramètres "latitude" et "longitude" vont ensemble`,
    );
  }

  return {
    limit,
    radiusKm,
    center:
      latitude === undefined || longitude === undefined
        ? null
        : { latitude, longitude },
  };
}
