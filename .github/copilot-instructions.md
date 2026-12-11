# Rules for the AI agent working in this repository

You are helping a team of university students build a small web app on top of their own database.
They are not computer science majors. They bring the idea; you write the code.

## How this app is built
- A Node.js + Express server in `server.js` (CommonJS, `require`) answers `/api/...` and serves the
  website built from `web/`. Any other page address gets `web/build/200.html`, and the browser shows the page.
- The website is a SvelteKit 3 single-page app in `web/`, with its own `package.json` (`"type": "module"`),
  styled with Tailwind 4 and the `@pocket-id/ui` components (`import { Button } from '@pocket-id/ui/button'`;
  icons are imports like `~icons/solar/star-bold`). Use one of those components before hand-styling HTML,
  and don't add other UI libraries. Write plain JavaScript in `.svelte` files (no TypeScript), and keep
  pages short and commented so the students can read them.
  - Pages are `web/src/routes/**/+page.svelte`; a page's data loads in its `+page.js` through `api()` in
    `web/src/lib/api.js`. Number-only ids use folders named `[id=id]` (matcher in `web/src/params.js`).
  - SvelteKit 3 differs from older guides: shared code is imported as `#lib/...` (not `$lib`), and the
    config is in `web/vite.config.js` (there is no `svelte.config.js`).
  - `npm install` also installs `web/`. `npm start` builds the website into `web/build/`, then starts
    Express. `npm run dev` also serves a live-reloading copy at http://localhost:5173 that sends `/api`
    to Express. After changing anything in `web/`, rebuild (`npm run build`) before testing on the server.
- Connection settings come from `.env` (see `.env.example`). Never put a password or connection string in code,
  and never print one. Never create or commit a `.env` file with real values in it.
- If `MONGODB_URI` is set, use the `mongodb` driver and the database named in `MONGODB_DB`.
  Otherwise use `mssql` with the `SQL_*` settings.
- The browser never talks to the database. The website calls routes like `GET /api/...` and `POST /api/...`,
  and the server runs the query and returns JSON.
- Always pass user input as query parameters (SQL Server: `request.input(...)`; MongoDB: values in the filter
  object, never strings built into `$where` or eval). Never concatenate user input into a SQL string.
- The server listens on `process.env.PORT || 3000`. When it starts, it prints a clickable link to the app:
  in a Codespace that is `https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
  (both are environment variables); otherwise `http://localhost:3000`. After you start the server, give the
  student that link and tell them to click it.

## How to work
1. Before writing code, look at the real data: run `npm run check`, and look at a few real records or rows
   so field names and types are right. Do not invent fields.
2. Make a small change, then start the server (`npm start`, which also rebuilds the website), test the
   routes you added with `curl`, and look at changed pages in the browser.
   Fix errors yourself before saying you are done.
3. The class login can READ `sample_airbnb` and WRITE only to the database named in `APP_DB`
   (default `info430_apps`). Every collection the app creates there must start with the `TEAM` value
   from `.env` (for example `team07_bookings`). Never drop or change other teams' collections.
   To index listings, first copy them into the team's own collection with an aggregation ending in
   `$out` (for example `team07_listings`), then index the copy. The cluster is small: `$project` only the
   fields the app needs (never `reviews`), so a copy stays under a few MB.
   In sample_airbnb, `price` is a Decimal128: convert it before doing math or showing it.
4. When you finish, explain in plain words what you changed, which query each page runs, and how
   the student can check one number by hand.
5. Append one line to `PROMPTS.md` for each request: the date, the student's prompt, and one sentence on what you did.
