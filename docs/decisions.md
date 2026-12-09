# Decisions

These are the decisions that shaped MFT CS Practice. I write each one down before building on it, so I can explain later why the code looks the way it does.

## Index

- [Stack: Astro pages and an Express API on one Vercel project](#stack-astro-pages-and-an-express-api-on-one-vercel-project)
- [Data: a read-only SQLite bank and history in Turso](#data-a-read-only-sqlite-bank-and-history-in-turso)
- [Access: a public repo, a demo mode and a passcode](#access-a-public-repo-a-demo-mode-and-a-passcode)
- [Options: wrong-answer pools, shuffled each test](#options-wrong-answer-pools-shuffled-each-test)
- [License: MIT for code, CC BY-NC 4.0 for questions](#license-mit-for-code-cc-by-nc-40-for-questions)

I rate each option on complexity (how much I have to build and learn), cost (money), and fit with what I already know: HTML, CSS and JavaScript from my site and Breakaway, PHP/MySQL from capk, Astro and React from the data science club site, and C/C++ from coursework.

## Stack: Astro pages and an Express API on one Vercel project

Decided 2026-12-08 (revised the same day: Astro added for the pages).

### Context

I'm studying for the ETS Major Field Test in Computer Science and want timed, randomized practice tests I can take on my phone or laptop. Only I use it, but it's also a portfolio project, and I may grow it later (more pages, other students, maybe a mobile app). The questions live in SQLite. Vercel hosts it for free from GitHub, and every push deploys.

### Options

| Option | Complexity | Cost | Fit with what I know | Pros | Cons |
|---|---|---|---|---|---|
| Express API + plain HTML/CSS/JS | Low | Free (Vercel Hobby) | Close | Least to learn | Hand-wired pages; no layouts or components as the app grows |
| Astro (static pages) + Express API, one Vercel project | Medium | Free | Close: Astro from the data science club site, JavaScript like Breakaway | Layouts and components for the pages; Markdown reference pages for free; a clean API boundary I can move or reuse later; one domain, so the login cookie is simple | Two tools to learn together; Astro's build runs before deploy |
| Astro only, with server endpoints | Medium | Free | Close | One framework | The backend is tied to Astro; harder to reuse the API from another client |
| Astro and Express as two Vercel projects | High | Free | Medium | Fully separate deploys | Two domains: cross-site cookies (blocked by Safari on iPhone), CORS |
| Next.js + React | High | Free | Medium | Résumé value | React, server components and Next routing all at once |

### What I chose and why

Astro for the pages and Express for the backend, deployed as one Vercel project:

- Astro builds static pages: home, test, results, review, history, notation and the cheat sheet. The output goes into `public/`.
- Express is the API under `/api/v1`. On Vercel the Express app becomes one function, and Vercel's CDN serves the Astro pages from `public/`.
- Pages and API share one domain, so the passcode cookie is a plain first-party cookie. That matters for my iPhone: Safari blocks cross-site cookies.
- The API is versioned and independent of Astro. If the project grows, I can move the API to its own server, put a mobile app on it, or switch some Astro pages to server rendering, without rewriting the backend.

### Consequences

- In development I run two processes: Astro's dev server (with `/api` proxied to Express) and Express. One `npm run dev` starts both.
- Security headers are set twice: by Express for API responses, and in `vercel.json` for the CDN-served pages. A test checks they match.
- Node 26.x (Active LTS since October 2026, the Vercel default), moved up from 24.x on 2026-12-08. I first picked 24.x because `node:sqlite` is a release candidate from 24.15.
- To check before building on it: Vercel serves a `public/` folder that's generated during the build. A first preview deploy in the scaffold step proves it.

### When I would revisit

If the API moves to its own host, or I need pages rendered per request (accounts for other students).

## Data: a read-only SQLite bank and history in Turso

Decided 2026-12-08.

### Context

Vercel Functions have a read-only filesystem. Only `/tmp` is writable, and it's lost when the instance stops. A SQLite file shipped with the app can be read but not saved to. I want my history on both my phone and my laptop.

### Options

| Option | Complexity | Cost | Fit with what I know | Pros | Cons |
|---|---|---|---|---|---|
| Bank bundled (read-only `node:sqlite`) + history in Turso | Medium | Free (Turso Free: 5 GB, 500M row reads, 10M row writes a month, checked 2026-12-08) | Close: SQL like MySQL in capk | History syncs across devices; question reads need no network; the bank can't be changed at runtime | A Turso account and two env vars |
| Bank bundled + history in the browser | Low | Free | Close | No accounts | History stuck on one device |
| Everything in Turso | Medium | Free | Close | One database | Every question read goes over the network; rebuilding the bank means pushing to Turso |

### What I chose and why

The hybrid. Practicing on any device was the requirement that decided it. Locally and in tests the history database is a plain SQLite file, so I don't need a Turso account to develop.

### Consequences

- The bank is rebuilt from `data/seed/*.json` at deploy time and opened with `readOnly: true`.
- There are two database clients: `node:sqlite` (synchronous, built in) and `@libsql/client` (async).

### When I would revisit

If I ever add accounts for other students.

## Access: a public repo, a demo mode and a passcode

Decided 2026-12-08.

### Context

I want the project on my GitHub portfolio, so the repo is public, answers included. That's fine for my own practice questions; the 16 official ETS samples are never in the repo. Visitors should be able to try it, but only my own attempts should be saved.

### What I chose and why

A public repo. Visitors get a demo mode: a 10-question sample test, graded on the server, with nothing written to the database. A passcode, stored in an environment variable, unlocks the full bank and my history on each of my devices through a signed cookie. It keeps the one write path (saving attempts) closed to strangers.

### When I would revisit

If I share it with classmates: that would need real accounts.

## Options: wrong-answer pools, shuffled each test

Decided 2026-12-08.

### Context

On the real test the options are fixed. For practice I don't want to memorize "the answer to the BFS question is A".

### What I chose and why

Each question stores one correct answer and a pool of wrong answers, each tied to a specific mistake. A test picks some wrong answers and shuffles the order. Explanations and traps refer to an option, not a letter, and the app shows whatever letter that option got in this test. Questions whose options have a natural order, such as "I only" or "I and II only", keep their order.

### Consequences

A migration script rewrites the letter references in the 127 seed questions, and the validator fails if any bare letter reference is left. New questions are written with option pools from the start.

## License: MIT for code, CC BY-NC 4.0 for questions

Decided 2026-12-08.

The code is MIT, like my other projects. The questions, explanations and figures are my own original work and use CC BY-NC 4.0: anyone may share and adapt them with credit, but not commercially. The ETS sample questions are not included.
