import { ARepository } from "../../core/base/Repository.js";
import { UserAvatar, UserAvatarMeta } from "./UserAvatars.model.js";

export class UserAvatarsRepository extends ARepository {
  protected tableName: string = "user_avatars";

  public async findByUserId(userId: string): Promise<UserAvatar | null> {
    const result = await this.query<UserAvatar>(
      `SELECT * FROM user_avatars WHERE user_id = $1;`,
      [userId],
    );

    return result.rows[0] ?? null;
  }

  /** Date de mise à jour sans charger l'image (pour construire l'URL versionnée). */
  public async findMetaByUserId(
    userId: string,
  ): Promise<UserAvatarMeta | null> {
    const result = await this.query<UserAvatarMeta>(
      `SELECT user_id, updated_at FROM user_avatars WHERE user_id = $1;`,
      [userId],
    );

    return result.rows[0] ?? null;
  }

  /** Crée ou remplace l'avatar et renvoie sa nouvelle date de mise à jour. */
  public async upsert(
    userId: string,
    mimeType: string,
    data: Buffer,
  ): Promise<UserAvatarMeta> {
    const result = await this.query<UserAvatarMeta>(
      `INSERT INTO user_avatars (user_id, mime_type, data)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id)
       DO UPDATE SET mime_type = EXCLUDED.mime_type, data = EXCLUDED.data, updated_at = now()
       RETURNING user_id, updated_at;`,
      [userId, mimeType, data],
    );
    return result.rows[0];
  }

  public async deleteByUserId(userId: string): Promise<void> {
    await this.query(`DELETE FROM user_avatars WHERE user_id = $1;`, [userId]);
  }
}
