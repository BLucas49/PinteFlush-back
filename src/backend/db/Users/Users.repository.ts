import { ARepository } from "../../core/base/Repository.js";
import { LeaderboardRow, NewUser, User, UserChanges } from "./Users.model.js";

const UPDATABLE_COLUMNS = [
  "first_name",
  "last_name",
  "email",
  "bio",
] as const satisfies readonly (keyof UserChanges)[];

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
   * Page du classement par élo (positions offset+1 à offset+limit), plus la ligne
   * de l'utilisateur `userId` où qu'il soit classé (elle peut être dans la page).
   * L'ordre (élo, puis id) est total : les pages s'enchaînent sans doublon ni trou.
   */
  public async findLeaderboardPage(
    userId: string,
    offset: number,
    limit: number,
  ): Promise<LeaderboardRow[]> {
    const result = await this.query<LeaderboardRow>(
      `WITH ranked AS (
         SELECT u.id, u.first_name, u.last_name, u.elo,
                a.updated_at AS avatar_updated_at,
                COUNT(ug.game_id) FILTER (WHERE ug.elo_delta IS NOT NULL)::int AS games_played,
                RANK() OVER (ORDER BY u.elo DESC)::int AS rank,
                ROW_NUMBER() OVER (ORDER BY u.elo DESC, u.id)::int AS pos,
                COUNT(*) OVER ()::int AS total
         FROM users u
         LEFT JOIN users_games ug ON ug.user_id = u.id
         LEFT JOIN user_avatars a ON a.user_id = u.id
         GROUP BY u.id, a.updated_at
       )
       SELECT * FROM ranked
       WHERE (pos > $2 AND pos <= $2 + $3) OR id = $1
       ORDER BY pos;`,
      [userId, offset, limit],
    );

    return result.rows;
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
      const games = await client.query<{ game_id: string }>(
        `SELECT game_id FROM users_games WHERE user_id = $1;`,
        [userId],
      );
      const gameIds = games.rows.map((g) => g.game_id);

      await client.query(
        `UPDATE users_games ug SET is_creator = true
         FROM (
           SELECT DISTINCT ON (other.game_id) other.game_id, other.user_id
           FROM users_games me
           JOIN games g ON g.id = me.game_id
             AND g.started_at IS NULL AND g.ended_at IS NULL
           JOIN users_games other
             ON other.game_id = me.game_id AND other.user_id <> me.user_id
           WHERE me.user_id = $1 AND me.is_creator
           ORDER BY other.game_id, other.joined_at, other.user_id
         ) successor
         WHERE ug.game_id = successor.game_id AND ug.user_id = successor.user_id;`,
        [userId],
      );

      const deleted = await client.query(
        `DELETE FROM users WHERE id = $1 RETURNING id;`,
        [userId],
      );
      if (deleted.rowCount === 0) return false;

      await client.query(
        `DELETE FROM games g WHERE g.id = ANY($1::uuid[])
           AND NOT EXISTS (SELECT 1 FROM users_games ug WHERE ug.game_id = g.id);`,
        [gameIds],
      );
      return true;
    });
  }
}
