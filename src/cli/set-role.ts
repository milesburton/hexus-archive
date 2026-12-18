import { loadConfig } from '../config.ts';
import { openDb } from '../db.ts';
import { isRole } from '../model.ts';
import { findUserByName, logAction, setUserRole } from '../repo.ts';

const [username, role] = process.argv.slice(2);

if (!username || !isRole(role)) {
  console.error('Usage: npm run user:role -- <username> <member|moderator|admin>');
  process.exit(2);
}

const db = openDb(loadConfig().dbPath);
const user = findUserByName(db, username);
if (!user) {
  console.error(`No member called ${username}`);
  process.exit(1);
}
setUserRole(db, user.id, role);
logAction(db, {
  actorId: null,
  action: 'role',
  targetType: 'user',
  targetId: user.id,
  detail: `${role} (command line)`,
});
console.log(`${user.username} is now ${role}`);
