// Writes a JSON backup of the owner's history database to stdout:
//   node --env-file-if-exists=.env scripts/export-history.js > history-backup.json
// Reads TURSO_DATABASE_URL and TURSO_AUTH_TOKEN (local file DB by default).
import { loadConfig } from '../server/config.js';
import { openHistory } from '../server/db/history.js';

const config = loadConfig(process.env);
const history = openHistory({ url: config.historyUrl, authToken: config.historyAuthToken });
try {
  await history.ready();
  const backup = await history.exportAll();
  process.stdout.write(JSON.stringify(backup, null, 2));
  process.stdout.write('\n');
} catch (error) {
  process.stderr.write(['History export failed: ', error instanceof Error ? error.name : 'Error', '\n'].join(''));
  process.exitCode = 1;
} finally {
  history.close();
}
