import { IResponse } from "../../core/base/Response.js";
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
