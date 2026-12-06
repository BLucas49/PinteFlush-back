import { ARepository } from "../../core/base/Repository.js";
import { NewUser, User, UserChanges } from "./Users.model.js";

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
}
