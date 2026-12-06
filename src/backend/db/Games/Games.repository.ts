import { ARepository } from "../../core/base/Repository.js";
import { Game, NewGame } from "./Games.model.js";

export class GamesRepository extends ARepository {
  protected tableName: string = "games";

  public async findById(id: string): Promise<Game | null> {
    const result = await this.query<Game>(
      `SELECT * FROM games WHERE id = $1;`,
      [id],
    );

    return result.rows[0] ?? null;
  }

  /**
   * Crée la partie et y inscrit son créateur, en une seule requête :
   * soit les deux lignes sont écrites, soit aucune.
   * Lève une erreur 23505 (unique_violation) si le code est déjà pris par une autre partie.
   */
  public async createWithCreator(
    game: NewGame,
    creatorId: string,
  ): Promise<Game> {
    const result = await this.query<Game>(
      `WITH new_game AS (
         INSERT INTO games (name, code, players, location)
         VALUES ($1, $2, $3, point($4, $5))
         RETURNING *
       ), creator AS (
         INSERT INTO users_games (is_creator, user_id, game_id)
         SELECT true, $6, id FROM new_game
       )
       SELECT * FROM new_game;`,
      [
        game.name,
        game.code,
        game.players,
        game.location.x,
        game.location.y,
        creatorId,
      ],
    );

    return result.rows[0];
  }
}
