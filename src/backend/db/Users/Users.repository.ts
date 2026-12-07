import { ARepository } from "../../core/base/Repository.js";
import { LeaderboardRow, NewUser, User, UserChanges } from "./Users.model.js";

const UPDATABLE_COLUMNS = [
  "first_name",
  "last_name",
  "email",
  "bio",
] as const satisfies readonly (keyof UserChanges)[];

/**
 * Ligne du classement d'un joueur (alias `u` = users) :
 * - games_played : parties terminées (élo calculé)
 * - rank : 1 + nombre de joueurs avec un meilleur élo (ex aequo : même rang)
 */
const LEADERBOARD_SELECT = `
  SELECT u.id, u.first_name, u.last_name, u.elo,
         a.updated_at AS avatar_updated_at,
         (SELECT COUNT(*) FROM users_games ug
          WHERE ug.user_id = u.id AND ug.elo_delta IS NOT NULL)::int AS games_played,
         (SELECT COUNT(*) FROM users o WHERE o.elo > u.elo)::int + 1 AS rank
  FROM users u
  LEFT JOIN user_avatars a ON a.user_id = u.id`;

export class UsersRepository extends ARepository {
  protected tableName: string = "users";

  public async findById(id: string): Promise<User | null> {
    const result = await this.query<User>(
      `SELECT * FROM users WHERE id = $1;`,
      [id],
    );

    return result.rows[0] ?? null;
  }

  public async findByMail(email: string): Promise<User | null> {
    const result = await this.query<User>(
      `SELECT * FROM users WHERE email = $1;`,
      [email],
    );

    return result.rows[0] ?? null;
  }

  /**
   * Page du classement par élo (positions offset+1 à offset+limit).
   * L'ordre (élo, puis id) est total : les pages s'enchaînent sans doublon ni trou.
   */
  public async findLeaderboardPage(
    offset: number,
    limit: number,
  ): Promise<LeaderboardRow[]> {
    const result = await this.query<LeaderboardRow>(
      `${LEADERBOARD_SELECT}
       ORDER BY u.elo DESC, u.id
       LIMIT $2 OFFSET $1;`,
      [offset, limit],
    );

    return result.rows;
  }

  /** Ligne du classement d'un joueur, ou null s'il n'existe pas. */
  public async findLeaderboardEntry(
    userId: string,
  ): Promise<LeaderboardRow | null> {
    const result = await this.query<LeaderboardRow>(
      `${LEADERBOARD_SELECT}
       WHERE u.id = $1;`,
      [userId],
    );

    return result.rows[0] ?? null;
  }

  public async count(): Promise<number> {
    const result = await this.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM users;`,
    );

    return result.rows[0].total;
  }

  /** Crée l'utilisateur et renvoie son id. */
  public async create(u: NewUser): Promise<string> {
    const result = await this.query<Pick<User, "id">>(
      `INSERT INTO users (email, first_name, last_name, password)
       VALUES ($1, $2, $3, $4)
       RETURNING id;`,
      [u.email, u.first_name, u.last_name, u.password],
    );
    return result.rows[0].id;
  }

  /** Met à jour les champs fournis et renvoie l'utilisateur, ou null s'il n'existe pas. */
  public async update(id: string, changes: UserChanges): Promise<User | null> {
    // Noms de colonnes issus d'une liste fixe, jamais de l'entrée utilisateur
    const columns = UPDATABLE_COLUMNS.filter(
      (column) => changes[column] !== undefined,
    );
    if (columns.length === 0) return this.findById(id);

    const assignments = columns.map((column, i) => `${column} = $${i + 2}`);
    const result = await this.query<User>(
      `UPDATE users SET ${assignments.join(", ")} WHERE id = $1 RETURNING *;`,
      [id, ...columns.map((column) => changes[column])],
    );

    return result.rows[0] ?? null;
  }

  /**
   * Supprime le compte et tout ce qui en dépend (sessions, avatar, inscriptions : ON DELETE CASCADE).
   * Lobbies non lancés dont il était l'hôte : le joueur arrivé le plus tôt prend sa place.
   * Parties restées sans aucun joueur : supprimées.
   * Renvoie false si le compte n'existe pas.
   */
  public async deleteAccount(userId: string): Promise<boolean> {
    return this.transaction(async (client) => {
      const myGames = await client.query<{
        game_id: string;
        is_creator: boolean;
        started_at: Date | null;
        ended_at: Date | null;
      }>(
        `SELECT ug.game_id, ug.is_creator, g.started_at, g.ended_at
         FROM users_games ug
         JOIN games g ON g.id = ug.game_id
         WHERE ug.user_id = $1;`,
        [userId],
      );

      // Lobbies dont il est l'hôte : le joueur arrivé le plus tôt devient créateur
      for (const game of myGames.rows) {
        const isLobby = game.started_at === null && game.ended_at === null;
        if (!game.is_creator || !isLobby) continue;

        const successor = await client.query<{ user_id: string }>(
          `SELECT user_id FROM users_games
           WHERE game_id = $1 AND user_id <> $2
           ORDER BY joined_at, user_id
           LIMIT 1;`,
          [game.game_id, userId],
        );
        if (successor.rows.length === 0) continue;

        await client.query(
          `UPDATE users_games SET is_creator = true
           WHERE game_id = $1 AND user_id = $2;`,
          [game.game_id, successor.rows[0].user_id],
        );
      }

      const deleted = await client.query(
        `DELETE FROM users WHERE id = $1 RETURNING id;`,
        [userId],
      );
      if (deleted.rowCount === 0) return false;

      // Parties où il ne reste plus personne
      for (const game of myGames.rows) {
        const players = await client.query(
          `SELECT user_id FROM users_games WHERE game_id = $1;`,
          [game.game_id],
        );
        if (players.rows.length === 0) {
          await client.query(`DELETE FROM games WHERE id = $1;`, [
            game.game_id,
          ]);
        }
      }
      return true;
    });
  }
}
