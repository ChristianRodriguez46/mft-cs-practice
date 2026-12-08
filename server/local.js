// Runs the app on this machine. Unlike Vercel, Express also serves the built
// Astro pages here, with the same security headers, so `npm start` behaves
// like production.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig(process.env);
const app = createApp({ config });
const site = fileURLToPath(new URL('../web/dist', import.meta.url));
app.use(express.static(site, { extensions: ['html'], index: 'index.html' }));

const port = Number(process.env.PORT) || 3000;
app.listen(port, '127.0.0.1', () => {
  console.log(`MFT CS Practice running at http://127.0.0.1:${port}`);
});
