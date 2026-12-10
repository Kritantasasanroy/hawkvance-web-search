import { sql } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.js';

export class Database {
  private constructor(
    readonly drizzle: PostgresJsDatabase<typeof schema>,
    private readonly client: postgres.Sql,
  ) {}

  static connect(url: string, poolSize: number): Database {
    const client = postgres(url, { max: poolSize, onnotice: () => undefined });
    return new Database(drizzle(client, { schema }), client);
  }

  async isReachable(): Promise<boolean> {
    try {
      await this.drizzle.execute(sql`select 1`);
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.client.end({ timeout: 5 });
  }
}
