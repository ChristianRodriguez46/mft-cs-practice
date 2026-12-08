// @ts-check
import { defineConfig } from 'astro/config';
import { URL, fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

// Static output only: Astro builds plain HTML, CSS and JS into web/dist,
// which Vercel serves from its CDN. The API is a separate Express function.
export default defineConfig({
  output: 'static',
  build: {
    // Keep every stylesheet and script in its own file so the
    // Content-Security-Policy can stay at script-src 'self' (no inline code).
    inlineStylesheets: 'never',
    // test.html rather than test/index.html: /test then works on Vercel (cleanUrls)
    // and on Express (extensions: html) without a redirect.
    format: 'file',
  },
  markdown: {
    // Syntax highlighting writes inline style attributes, which the CSP refuses.
    syntaxHighlight: false,
  },
  devToolbar: { enabled: false },
  vite: {
    build: { assetsInlineLimit: 0 },
    server: {
      // Browser code imports the pure timer helpers from server/core.
      fs: { allow: [repoRoot] },
      // In development, Astro (port 4321) forwards API calls to Express (port 3000),
      // so the browser sees one origin, just like production.
      proxy: { '/api': 'http://127.0.0.1:3000' },
    },
  },
});
