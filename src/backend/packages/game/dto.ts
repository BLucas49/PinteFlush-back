import { IResponse } from "../../core/base/Response.js";
import { BadRequestError } from "../../core/types/errors.js";
import { readString } from "../../core/utils/validation.js";
import { isGameCode } from "../../core/utils/gameCode.js";
import { isInviteToken } from "../../core/utils/invite.js";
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
  /** Lancée par le créateur : les joueurs rejoignent la table, le lobby est figé. */
  startedAt: Date | null;
  endedAt: Date | null;
}

/** Ticket à passer à la connexion Colyseus (client.auth.token). */
export interface TableTicketResponse extends IResponse {
  token: string;
  expiresIn: number;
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

  return { name, players, location: readLocation(body) };
}

/** Position GPS du joueur, envoyée à la création et à l'inscription. */
function readLocation(body: Record<string, unknown>): Coordinates {
  const { location } = body;
  if (!isRecord(location)) {
    throw new BadRequestError(
      `Le champ "location" doit contenir "latitude" et "longitude"`,
    );
  }

  return {
    latitude: readCoordinate(location, "latitude", 90),
    longitude: readCoordinate(location, "longitude", 180),
  };
}

/** Joueur affiché dans le lobby. */
export interface LobbyPlayer {
  id: string;
  firstName: string;
  lastName: string;
  elo: number;
  /** null sans avatar. */
  avatarUrl: string | null;
  isCreator: boolean;
  joinedAt: Date;
}

/** Partie et joueurs inscrits. `players` reste le nombre maximum de places. */
export interface GameLobbyResponse extends GameResponse {
  /** Le créateur en premier, puis par ordre d'arrivée. */
  members: LobbyPlayer[];
}

export interface JoinGameInput {
  token: string;
  location: Coordinates;
}

/** Invitation à transmettre au joueur invité (QR code ou saisie). */
export interface InvitationResponse extends IResponse {
  token: string;
  /** Durée de validité restante, en secondes. */
  expiresIn: number;
}

export function parseJoinGameInput(body: unknown): JoinGameInput {
  if (!isRecord(body)) throw new BadRequestError();

  const token = readString(body, "token", { max: 20 }).toUpperCase();
  if (!isInviteToken(token)) {
    throw new BadRequestError("Invitation invalide");
  }
  return { token, location: readLocation(body) };
}

/** Code reçu dans le corps ou dans l'URL, normalisé en majuscules. */
export function parseGameCode(raw: unknown): string {
  const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (!isGameCode(code)) {
    throw new BadRequestError("Code de partie invalide");
  }
  return code;
}
