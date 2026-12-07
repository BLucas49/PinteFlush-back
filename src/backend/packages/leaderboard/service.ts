import { AService } from "../../core/base/Service.js";
import { toAvatarUrl } from "../../core/utils/avatar.js";
import {
  PlayingFieldRow,
  PlayingFieldsFilter,
} from "../../db/Games/Games.model.js";
import { LeaderboardRow } from "../../db/Users/Users.model.js";
import {
  LEADERBOARD_PAGE_SIZE,
  LeaderboardEntry,
  LeaderboardPageResponse,
  PlayingFieldResponse,
} from "./dto.js";

const toLeaderboardEntry = (row: LeaderboardRow): LeaderboardEntry => ({
  id: row.id,
  rank: row.rank,
  firstName: row.first_name,
  lastName: row.last_name,
  elo: row.elo,
  gamesPlayed: row.games_played,
  avatarUrl:
    row.avatar_updated_at === null
      ? null
      : toAvatarUrl(row.id, row.avatar_updated_at),
});

const toPlayingField = (row: PlayingFieldRow): PlayingFieldResponse => ({
  id: row.id,
  name: row.name,
  location: { latitude: row.lat, longitude: row.lng },
  gamesCount: row.games_count,
});

export class LeaderboardService extends AService {
  public getPage = async (
    userId: string,
    to: number,
  ): Promise<LeaderboardPageResponse> => {
    const rows = await this.rManager
      .Users()
      .findLeaderboardPage(userId, to, LEADERBOARD_PAGE_SIZE);

    const pageRows = rows.filter(
      (row) => row.pos > to && row.pos <= to + LEADERBOARD_PAGE_SIZE,
    );
    const meRow = rows.find((row) => row.id === userId);
    const total = rows[0]?.total ?? 0;
    const next = to + LEADERBOARD_PAGE_SIZE;

    return {
      players: pageRows.map(toLeaderboardEntry),
      me: meRow ? toLeaderboardEntry(meRow) : null,
      total,
      nextTo: next < total ? next : null,
    };
  };

  public getPlayingFields = async (
    filter: PlayingFieldsFilter,
  ): Promise<PlayingFieldResponse[]> => {
    const rows = await this.rManager.Games().findPlayingFields(filter);
    return rows.map(toPlayingField);
  };
}
