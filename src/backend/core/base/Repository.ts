import { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";

export abstract class ARepository {
  protected readonly pool: Pool;
  protected abstract readonly tableName: string;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  protected async query<R extends QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<QueryResult<R>> {
    try {
      // pool.query gère lui-même l'acquisition et la libération du client
      return await this.pool.query<R>(sql, params);
    } catch (error) {
      console.error(`Database query error: ${sql}`, error);
      throw error;
    }
  }

  /**
   * Exécute `fn` dans une transaction sur une connexion dédiée :
   * COMMIT si elle réussit, ROLLBACK si elle lève une erreur.
   */
  protected async transaction<T>(
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Database transaction error", error);
      throw error;
    } finally {
      client.release();
    }
  }
}
