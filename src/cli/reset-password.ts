import { resetPassword } from '../accounts.ts';
import { loadConfig } from '../config.ts';
import { openDb } from '../db.ts';

const [username] = process.argv.slice(2);

if (!username) {
  console.error('Usage: npm run user:password -- <username>');
  process.exit(2);
}

const password = await resetPassword(openDb(loadConfig().dbPath), username);
if (password === null) {
  console.error(`No member called ${username}`);
  process.exit(1);
}
console.log(`New password for ${username}: ${password}`);
console.log('They have been logged out everywhere and must choose a new password at their next login.');
