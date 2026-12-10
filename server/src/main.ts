import { buildApp } from './app.js';
import { Configuration } from './config.js';
import { Database } from './db/client.js';
import { migrateDatabase } from './db/migrate.js';

const configuration = Configuration.from(process.env);
const environment = configuration.environment;
const database = Database.connect(environment.DATABASE_URL, environment.DATABASE_POOL_SIZE);
await migrateDatabase(database);
const app = await buildApp(configuration, database);

const stop = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await database.close();
  process.exit(0);
};
process.on('SIGTERM', () => void stop('SIGTERM'));
process.on('SIGINT', () => void stop('SIGINT'));

await app.listen({ host: environment.HOST, port: environment.PORT });
if (configuration.signIn === null) {
  app.log.warn('No OIDC provider is configured: the console is off. Make keys with `pnpm keys:create`.');
}
