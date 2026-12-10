import { parseArgs } from 'node:util';
import { Accounts } from '../accounts/accounts.js';
import { Configuration } from '../config.js';
import { Database } from '../db/client.js';
import { migrateDatabase } from '../db/migrate.js';

/// Makes an API key from the command line, for self-hosting without an identity provider:
///
///   pnpm keys:create --email you@example.com --name "Research agent"
///
/// The account is `local:<email>`; the email decides unlimited credits like any other.
const { values } = parseArgs({
  options: { email: { type: 'string' }, name: { type: 'string', default: 'Command line' } },
});
if (values.email === undefined || !/^[^@\s]+@[^@\s]+$/.test(values.email)) {
  console.error('Usage: pnpm keys:create --email you@example.com [--name "What it is for"]');
  process.exit(2);
}

const configuration = Configuration.from(process.env);
const environment = configuration.environment;
const database = Database.connect(environment.DATABASE_URL, 1);
try {
  await migrateDatabase(database);
  const accounts = new Accounts(database, configuration.allowance, environment.ADDRESS_HASH_SECRET);
  const account = await accounts.local(values.email, new Date());
  const { key } = await accounts.createKey(account, values.name ?? 'Command line');
  console.log(`API key for ${account.email}${account.unlimited ? ' (unlimited)' : ''}:\n\n  ${key}\n\nIt is shown only now. Keep it secret.`);
} finally {
  await database.close();
}
