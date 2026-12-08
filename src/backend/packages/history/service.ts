import { AService } from "../../core/base/Service.js";
import { NotFoundError } from "../../core/types/errors.js";
import {
  GameSummaryRow,
  GameWinnerRow,
  HistoryFilters,
} from "../../db/Games/Games.model.js";
import {
  GameSummaryResponse,
  getHistoryCursors,
  HISTORY_PAGE_SIZE,
  HistoryPageResponse,
  OpponentsResponse,
} from "./dto.js";

export const toGameSummary = (
  row: GameSummaryRow,
  winner: GameWinnerRow | null,
): GameSummaryResponse => ({
  id: row.id,
  name: row.name,
  endedAt: row.ended_at.toISOString(),
  playersCount: row.players_count,
  winner:
    winner === null
      ? null
      : {
          id: winner.id,
          firstName: winner.first_name,
          lastName: winner.last_name,
        },
  me:
    row.my_place === null
      ? null
      : { place: row.my_place, eloDelta: row.my_elo_delta ?? 0 },
});

export class HistoryService extends AService {
  public getPage = async (
    userId: string,
    to: number,
    filters: HistoryFilters,
  ): Promise<HistoryPageResponse> => {
    const games = this.rManager.Games();
    const rows = await games.findHistoryPage(
      userId,
      to,
      HISTORY_PAGE_SIZE,
      filters,
    );
    const total = await games.countHistory(userId, filters);

    const summaries: GameSummaryResponse[] = [];
    for (const row of rows) {
      const winner = await games.findWinner(row.id);
      summaries.push(toGameSummary(row, winner));
    }

    return {
      games: summaries,
      total,
      ...getHistoryCursors(to, total),
    };
  };

  public getOpponents = async (userId: string): Promise<OpponentsResponse> => {
    const rows = await this.rManager.Games().findOpponents(userId);
    return {
      opponents: rows.map((row) => ({
        id: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
      })),
    };
  };

  public getGame = async (
    userId: string,
    gameId: string,
  ): Promise<GameSummaryResponse> => {
    const games = this.rManager.Games();
    const row = await games.findSummary(gameId, userId);
    if (row === null) {
      throw new NotFoundError("Partie");
    }
    const winner = await games.findWinner(gameId);
    return toGameSummary(row, winner);
  };
}
