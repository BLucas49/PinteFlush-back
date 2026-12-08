import { IResponse } from "../../core/base/Response.js";
import { BadRequestError } from "../../core/types/errors.js";
import { HistoryFilters } from "../../db/Games/Games.model.js";
import { assertUuid, parseOffset } from "../../core/utils/validation.js";

export const HISTORY_PAGE_SIZE = 5;

export interface GameWinner {
  id: string;
  firstName: string;
  lastName: string;
}

export interface MyGameResult {
  place: number;
  eloDelta: number;
}

export interface GameSummaryResponse extends IResponse {
  id: string;
  name: string;
  endedAt: string;
  playersCount: number;
  winner: GameWinner | null;
  me: MyGameResult | null;
}

export interface HistoryPageResponse extends IResponse {
  games: GameSummaryResponse[];
  total: number;
  prevTo: number | null;
  nextTo: number | null;
}

export function parseHistoryTo(raw: unknown): number {
  return parseOffset(raw, "to");
}

export interface OpponentsResponse extends IResponse {
  opponents: GameWinner[];
}

/** `?result=win|loss&opponent=<id>`, les deux facultatifs. */
export function parseHistoryFilters(
  result: unknown,
  opponent: unknown,
): HistoryFilters {
  if (result !== undefined && result !== "win" && result !== "loss") {
    throw new BadRequestError('Le paramètre "result" doit valoir win ou loss');
  }
  return {
    result: result ?? null,
    opponentId:
      opponent === undefined ? null : assertUuid(opponent, "opponent"),
  };
}

export function parseGameId(raw: unknown): string {
  return assertUuid(raw, "gameId");
}

export function getHistoryCursors(
  to: number,
  total: number,
): Pick<HistoryPageResponse, "prevTo" | "nextTo"> {
  const next = to + HISTORY_PAGE_SIZE;
  return {
    prevTo: to === 0 ? null : Math.max(to - HISTORY_PAGE_SIZE, 0),
    nextTo: next < total ? next : null,
  };
}
