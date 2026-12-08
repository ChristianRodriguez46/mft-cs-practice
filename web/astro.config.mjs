// @ts-check
import { defineConfig } from 'astro/config';

// Static output only: Astro builds plain HTML, CSS and JS into web/dist,
// which Vercel serves from its CDN. The API is a separate Express function.
export default defineConfig({
  output: 'static',
  build: {
    // Keep every stylesheet and script in its own file so the
    // Content-Security-Policy can stay at script-src 'self' (no inline code).
    inlineStylesheets: 'never',
  },
  vite: {
    build: { assetsInlineLimit: 0 },
    server: {
      // In development, Astro (port 4321) forwards API calls to Express (port 3000),
      // so the browser sees one origin, just like production.
      proxy: { '/api': 'http://127.0.0.1:3000' },
    },
  },
});
