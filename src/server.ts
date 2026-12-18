import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { purgeExpiredSessions } from './repo.ts';

const config = loadConfig();
const db = openDb(config.dbPath);
const app = createApp({ db, trustProxy: config.trustProxy });

setInterval(() => purgeExpiredSessions(db), 60 * 60 * 1000).unref();

app.listen(config.port, () => {
  console.log(`Hexus Archive listening on port ${config.port}`);
});
