# Rules for the AI agent working in this repository

You are helping a team of university students build a small web app on top of their own database.
They are not computer science majors. They bring the idea; you write the code.

## How this app is built
- A Node.js + Express server in `server.js`, serving plain HTML, CSS and JavaScript from `public/`.
  No React, no build step, no frameworks the students would have to learn. Keep it simple enough to read.
- Connection settings come from `.env` (see `.env.example`). Never put a password or connection string in code,
  and never print one. Never create or commit a `.env` file with real values in it.
- This team's app uses PostgreSQL: the `pg` driver with `DATABASE_URL`, on the `airbnb` database built by
  `scripts/postgres/` (schema in `scripts/postgres/schema.sql`). Pass values as `$1, $2, ...` parameters.
  The MongoDB (`MONGODB_URI`) and SQL Server (`SQL_*`) settings are not used by `server.js`.
- Every change to the app's own tables (users, user_credentials, bookmarks, and any new ones) is a new
  numbered block at the end of `scripts/postgres/migrations.sql`, using the template there. Never edit a
  migration that has already run; never change tables by hand. Test on a copy of the database first.
- Accounts and sign-in live in `auth.js` (passwords, sessions, cookie) and `routes/account.js` (endpoints);
  queries use the shared pool in `db.js`. For a route that needs a signed-in user, add `auth.requireUser`
  and use `req.user.user_id`; never trust a user id sent by the browser. Never return `password_hash`,
  session tokens or `token_hash` in a response.
- The browser never talks to the database. The page calls routes like `GET /api/...` and `POST /api/...`,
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
2. Make a small change, then start the server (`npm start`) and test the routes you added with `curl`.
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
