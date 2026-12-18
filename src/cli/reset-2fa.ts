import { resetTwoFactor } from '../accounts.ts';
import { loadConfig } from '../config.ts';
import { openDb } from '../db.ts';

const [username] = process.argv.slice(2);

if (!username) {
  console.error('Usage: npm run user:reset-2fa -- <username>');
  process.exit(2);
}

if (!resetTwoFactor(openDb(loadConfig().dbPath), username)) {
  console.error(`No member called ${username}`);
  process.exit(1);
}
console.log(`Two-factor authentication is off for ${username} and they have been logged out.`);
console.log('Staff must set it up again at their next login.');
