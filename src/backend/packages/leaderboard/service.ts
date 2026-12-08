import { AService } from "../../core/base/Service.js";
import { toAvatarUrl } from "../../core/utils/avatar.js";
import { distanceKm } from "../../core/utils/distance.js";
import {
  EndedGameRow,
  PlayingFieldsFilter,
} from "../../db/Games/Games.model.js";
import { LeaderboardRow } from "../../db/Users/Users.model.js";
import { Coordinates } from "../game/dto.js";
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

/** location des parties : x = longitude, y = latitude. */
const toCoordinates = (game: EndedGameRow): Coordinates => ({
  latitude: game.location.y,
  longitude: game.location.x,
});

/**
 * Regroupe les parties par lieu. Les parties arrivent de la plus récente à la plus
 * ancienne : la première d'un lieu donne son nom au terrain.
 */
export function groupByLocation(games: EndedGameRow[]): PlayingFieldResponse[] {
  const fields = new Map<string, PlayingFieldResponse>();

  for (const game of games) {
    // Positions GPS moyennes, jamais identiques d'une soirée à l'autre : ~100 m près
    const key = `${game.location.x.toFixed(3)},${game.location.y.toFixed(3)}`;
    const field = fields.get(key);
    if (field === undefined) {
      fields.set(key, {
        id: game.id,
        name: game.name,
        lastGameId: game.id,
        location: toCoordinates(game),
        gamesCount: 1,
      });
    } else {
      field.gamesCount++;
      // L'id du terrain : le plus petit id de ses parties
      if (game.id < field.id) field.id = game.id;
    }
  }

  return [...fields.values()];
}

export class LeaderboardService extends AService {
  public getPage = async (
    userId: string,
    to: number,
  ): Promise<LeaderboardPageResponse> => {
    const users = this.rManager.Users();
    const rows = await users.findLeaderboardPage(to, LEADERBOARD_PAGE_SIZE);
    const meRow = await users.findLeaderboardEntry(userId);
    const total = await users.count();
    const next = to + LEADERBOARD_PAGE_SIZE;

    return {
      players: rows.map(toLeaderboardEntry),
      me: meRow ? toLeaderboardEntry(meRow) : null,
      total,
      nextTo: next < total ? next : null,
    };
  };

  /**
   * Les `limit` dernières parties terminées (dans le rayon si un centre est donné),
   * regroupées par lieu.
   */
  public getPlayingFields = async ({
    limit,
    radiusKm,
    center,
  }: PlayingFieldsFilter): Promise<PlayingFieldResponse[]> => {
    const games = this.rManager.Games();

    if (center === null) {
      return groupByLocation(await games.findEndedGames(limit));
    }

    const nearby = (await games.findEndedGames(null)).filter(
      (game) => distanceKm(center, toCoordinates(game)) <= radiusKm,
    );
    return groupByLocation(nearby.slice(0, limit));
  };
}
