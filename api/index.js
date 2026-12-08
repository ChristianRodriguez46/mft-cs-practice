// Vercel entry point: every /api/* request is rewritten here (see vercel.json),
// and Vercel runs the exported Express app as one function.
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';

export default createApp({ config: loadConfig(process.env) });
