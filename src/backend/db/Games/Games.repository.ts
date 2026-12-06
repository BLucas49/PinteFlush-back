import { ARepository } from "../../core/base/Repository.js";
import { Game, JoinGameResult, NewGame } from "./Games.model.js";

export class GamesRepository extends ARepository {
  protected tableName: string = "games";

  public async findById(id: string): Promise<Game | null> {
    const result = await this.query<Game>(
      `SELECT * FROM games WHERE id = $1;`,
      [id],
    );

    return result.rows[0] ?? null;
  }

  public async findByCode(code: string): Promise<Game | null> {
    const result = await this.query<Game>(
      `SELECT * FROM games WHERE code = $1;`,
      [code],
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

  /**
   * Inscrit le joueur dans la partie correspondant au code.
   * La ligne de la partie est verrouillée (FOR UPDATE) le temps de la transaction :
   * deux joueurs qui rejoignent en même temps passent l'un après l'autre,
   * donc la partie ne peut pas dépasser son nombre de places.
   */
  public async joinByCode(
    code: string,
    userId: string,
  ): Promise<JoinGameResult> {
    return this.transaction(async (client) => {
      const games = await client.query<Game>(
        `SELECT * FROM games WHERE code = $1 FOR UPDATE;`,
        [code],
      );
      const game = games.rows[0];
      if (game === undefined) return { status: "not_found" };

      const members = await client.query<{ user_id: string }>(
        `SELECT user_id FROM users_games WHERE game_id = $1;`,
        [game.id],
      );
      if (members.rows.some((m) => m.user_id === userId)) {
        return { status: "already_joined", game };
      }
      if (game.ended_at !== null) return { status: "ended" };
      if (members.rows.length >= game.players) return { status: "full" };

      await client.query(
        `INSERT INTO users_games (is_creator, user_id, game_id) VALUES (false, $1, $2);`,
        [userId, game.id],
      );
      return { status: "joined", game };
    });
  }
}
