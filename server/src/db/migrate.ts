import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { Database } from './client.js';

/// Applies the migrations in ./drizzle. Run before the server starts; the Docker image does.
export async function migrateDatabase(database: Database): Promise<void> {
  await migrate(database.drizzle, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.DATABASE_URL;
  if (url === undefined) {
    throw new Error('Set DATABASE_URL.');
  }
  const database = Database.connect(url, 1);
  await migrateDatabase(database);
  await database.close();
  console.log('Migrations applied.');
}
