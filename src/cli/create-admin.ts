import { writeFileSync } from 'node:fs';
import { createAdmin } from '../accounts.ts';
import { loadConfig } from '../config.ts';
import { openDb } from '../db.ts';

const [username, email, outFile] = process.argv.slice(2);

if (!username || !email) {
  console.error('Usage: npm run user:create-admin -- <username> <email> [password-file]');
  process.exit(2);
}

const result = await createAdmin(openDb(loadConfig().dbPath), username, email);
if (!result.ok) {
  console.error(result.error);
  process.exit(1);
}
const steps = [
  `Administrator ${username} created.`,
  'At first login they must choose a new password, then set up two-factor authentication.',
];
if (outFile) {
  writeFileSync(outFile, `${result.password}\n`, { mode: 0o600, flag: 'wx' });
  console.log(
    [...steps, `One-time password written to ${outFile} (mode 600). Delete it after use.`].join('\n'),
  );
} else {
  console.log([...steps, `One-time password: ${result.password}`].join('\n'));
}
