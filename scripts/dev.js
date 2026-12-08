// Starts Express (API on :3000, restarts on change) and Astro's dev server (:4321).
// Open http://localhost:4321; Astro forwards /api to Express.
import { spawn } from 'node:child_process';

const children = [
  spawn(process.execPath, ['--env-file-if-exists=.env', '--watch', 'server/local.js'], { stdio: 'inherit' }),
  spawn('npx', ['astro', 'dev', '--root', 'web'], { stdio: 'inherit' }),
];

function stopAll() {
  for (const child of children) child.kill();
  process.exit();
}
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
for (const child of children) child.on('exit', stopAll);
