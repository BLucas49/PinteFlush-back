import { ARepository } from "../../core/base/Repository.js";
import {
  EndedGameRow,
  Game,
  GameMember,
  GameSummaryRow,
  GameWinnerRow,
  JoinGameResult,
  LeaveGameResult,
  NewGame,
  PlayerResult,
  StartGameResult,
} from "./Games.model.js";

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
   * Parties terminées, de la plus récente à la plus ancienne.
   * `limit` à null : toutes les parties.
   */
  public async findEndedGames(limit: number | null): Promise<EndedGameRow[]> {
    const result = await this.query<EndedGameRow>(
      `SELECT id, name, location
       FROM games
       WHERE ended_at IS NOT NULL
       ORDER BY ended_at DESC
       LIMIT $1;`,
      [limit],
    );

    return result.rows;
  }

  /** Mes parties terminées, de la plus récente à la plus ancienne, à partir de la position `offset`. */
  public async findHistoryPage(
    userId: string,
    offset: number,
    limit: number,
  ): Promise<GameSummaryRow[]> {
    const result = await this.query<GameSummaryRow>(
      `SELECT g.id, g.name, g.ended_at,
              (SELECT COUNT(*) FROM users_games p WHERE p.game_id = g.id)::int AS players_count,
              me.finished_place AS my_place,
              me.elo_delta AS my_elo_delta
       FROM games g
       JOIN users_games me ON me.game_id = g.id
       WHERE me.user_id = $1 AND g.ended_at IS NOT NULL
       ORDER BY g.ended_at DESC, g.id DESC
       LIMIT $3 OFFSET $2;`,
      [userId, offset, limit],
    );

    return result.rows;
  }

  /** Nombre de parties terminées auxquelles le joueur a participé. */
  public async countHistory(userId: string): Promise<number> {
    const result = await this.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM games g
       JOIN users_games me ON me.game_id = g.id
       WHERE me.user_id = $1 AND g.ended_at IS NOT NULL;`,
      [userId],
    );

    return result.rows[0].total;
  }

  /** Une partie terminée, vue par `userId` (même s'il n'y a pas participé), ou null. */
  public async findSummary(
    gameId: string,
    userId: string,
  ): Promise<GameSummaryRow | null> {
    const result = await this.query<GameSummaryRow>(
      `SELECT g.id, g.name, g.ended_at,
              (SELECT COUNT(*) FROM users_games p WHERE p.game_id = g.id)::int AS players_count,
              me.finished_place AS my_place,
              me.elo_delta AS my_elo_delta
       FROM games g
       LEFT JOIN users_games me ON me.game_id = g.id AND me.user_id = $2
       WHERE g.id = $1 AND g.ended_at IS NOT NULL;`,
      [gameId, userId],
    );

    return result.rows[0] ?? null;
  }

  /** Vainqueur de la partie (1re place ; ex aequo : le meilleur gain d'élo), ou null. */
  public async findWinner(gameId: string): Promise<GameWinnerRow | null> {
    const result = await this.query<GameWinnerRow>(
      `SELECT u.id, u.first_name, u.last_name
       FROM users_games ug
       JOIN users u ON u.id = ug.user_id
       WHERE ug.game_id = $1 AND ug.finished_place = 1
       ORDER BY ug.elo_delta DESC, u.id
       LIMIT 1;`,
      [gameId],
    );

    return result.rows[0] ?? null;
  }

  /** Joueurs inscrits, le créateur en premier puis par ordre d'arrivée. */
  public async findMembers(gameId: string): Promise<GameMember[]> {
    const result = await this.query<GameMember>(
      `SELECT u.id AS user_id, u.first_name, u.last_name, u.elo,
              ug.is_creator, ug.joined_at, a.updated_at AS avatar_updated_at
       FROM users_games ug
       JOIN users u ON u.id = ug.user_id
       LEFT JOIN user_avatars a ON a.user_id = u.id
       WHERE ug.game_id = $1
       ORDER BY ug.is_creator DESC, ug.joined_at, u.id;`,
      [gameId],
    );

    return result.rows;
  }

  /**
   * Crée la partie et y inscrit son créateur, dans une transaction :
   * soit les deux lignes sont écrites, soit aucune.
   * Lève une erreur 23505 (unique_violation) si le code est déjà pris par une autre partie.
   */
  public async createWithCreator(
    game: NewGame,
    creatorId: string,
  ): Promise<Game> {
    return this.transaction(async (client) => {
      const result = await client.query<Game>(
        `INSERT INTO games (name, code, players, location)
         VALUES ($1, $2, $3, point($4, $5))
         RETURNING *;`,
        [game.name, game.code, game.players, game.location.x, game.location.y],
      );
      const created = result.rows[0];

      await client.query(
        `INSERT INTO users_games (is_creator, user_id, game_id) VALUES (true, $1, $2);`,
        [creatorId, created.id],
      );
      return created;
    });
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
      if (game.started_at !== null) return { status: "started" };
      if (members.rows.length >= game.players) return { status: "full" };

      await client.query(
        `INSERT INTO users_games (is_creator, user_id, game_id) VALUES (false, $1, $2);`,
        [userId, game.id],
      );
      return { status: "joined", game };
    });
  }

  /**
   * Désinscrit le joueur de la partie (lobby), sous le même verrou que joinByCode.
   * Si le créateur part, le joueur arrivé le plus tôt devient créateur ;
   * si plus personne n'est inscrit, la partie est supprimée (son code est libéré).
   * Non inscrit : "not_found", comme pour le lobby.
   */
  public async leaveByCode(
    code: string,
    userId: string,
  ): Promise<LeaveGameResult> {
    return this.transaction(async (client) => {
      const games = await client.query<Game>(
        `SELECT * FROM games WHERE code = $1 FOR UPDATE;`,
        [code],
      );
      const game = games.rows[0];
      if (game === undefined) return { status: "not_found" };

      const members = await client.query<{
        user_id: string;
        is_creator: boolean;
      }>(
        `SELECT user_id, is_creator FROM users_games WHERE game_id = $1
         ORDER BY joined_at, user_id;`,
        [game.id],
      );
      const me = members.rows.find((m) => m.user_id === userId);
      if (me === undefined) return { status: "not_found" };
      // Le classement d'une partie terminée fait partie de l'historique
      if (game.ended_at !== null) return { status: "ended" };
      if (game.started_at !== null) return { status: "started" };

      const successor = members.rows.find((m) => m.user_id !== userId);
      if (successor === undefined) {
        // Les inscriptions suivent (ON DELETE CASCADE)
        await client.query(`DELETE FROM games WHERE id = $1;`, [game.id]);
        return { status: "left", gameDeleted: true };
      }

      await client.query(
        `DELETE FROM users_games WHERE game_id = $1 AND user_id = $2;`,
        [game.id, userId],
      );
      if (me.is_creator) {
        await client.query(
          `UPDATE users_games SET is_creator = true
           WHERE game_id = $1 AND user_id = $2;`,
          [game.id, successor.user_id],
        );
      }
      return { status: "left", gameDeleted: false };
    });
  }

  /**
   * Lancement par le créateur (au moins 2 inscrits). Déjà lancée : renvoie la partie.
   * Ensuite, plus personne ne rejoint ni ne quitte le lobby.
   */
  public async startByCode(
    code: string,
    userId: string,
  ): Promise<StartGameResult> {
    return this.transaction(async (client) => {
      const games = await client.query<Game>(
        `SELECT * FROM games WHERE code = $1 FOR UPDATE;`,
        [code],
      );
      const game = games.rows[0];
      if (game === undefined) return { status: "not_found" };

      const members = await client.query<{
        user_id: string;
        is_creator: boolean;
      }>(`SELECT user_id, is_creator FROM users_games WHERE game_id = $1;`, [
        game.id,
      ]);
      const me = members.rows.find((m) => m.user_id === userId);
      if (me === undefined) return { status: "not_found" };
      if (game.ended_at !== null) return { status: "ended" };
      if (game.started_at !== null) return { status: "started", game };
      if (!me.is_creator) return { status: "not_creator" };
      if (members.rows.length < 2) return { status: "not_enough_players" };

      const started = await client.query<Game>(
        `UPDATE games SET started_at = now() WHERE id = $1 RETURNING *;`,
        [game.id],
      );
      return { status: "started", game: started.rows[0] };
    });
  }

  /**
   * Termine la partie et enregistre le résultat de ceux qui l'ont jouée (place, élo).
   * Sans effet si elle est déjà terminée : renvoie alors false.
   */
  public async saveResults(
    gameId: string,
    results: PlayerResult[],
  ): Promise<boolean> {
    return this.transaction(async (client) => {
      const ended = await client.query(
        `UPDATE games SET ended_at = now()
         WHERE id = $1 AND ended_at IS NULL RETURNING id;`,
        [gameId],
      );
      if (ended.rowCount === 0) return false;

      for (const { userId, place, eloDelta } of results) {
        await client.query(
          `UPDATE users_games SET finished_place = $3, elo_delta = $4
           WHERE game_id = $1 AND user_id = $2;`,
          [gameId, userId, place, eloDelta],
        );
        await client.query(`UPDATE users SET elo = elo + $2 WHERE id = $1;`, [
          userId,
          eloDelta,
        ]);
      }
      return true;
    });
  }
}
