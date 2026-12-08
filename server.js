// The server: serves the page in public/ and answers /api/... requests by querying PostgreSQL.
// The browser never talks to the database directly.
// The database is the airbnb listings converted to tables (see scripts/postgres/schema.sql),
// plus the app's own tables (see scripts/postgres/migrations.sql).
require('dotenv').config();
const express = require('express');
const { pool } = require('./db');
const auth = require('./auth');
const accountRoutes = require('./routes/account');

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static('public'));

// Requests that change something must send JSON. A form on another website can't send JSON
// to us, so together with the SameSite cookie this blocks cross-site requests made in a user's name.
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.is('application/json')) return next();
  res.status(415).json({ error: 'Send the request body as JSON (Content-Type: application/json).' });
});

// Every /api request: if the browser has a valid session cookie, req.user is the signed-in user.
app.use('/api', auth.loadSession);
app.use('/api', accountRoutes);

// Turn user text into a LIKE pattern that means "contains this text".
// Escaping stops % and _ in the search from acting as wildcards.
function containsPattern(text) {
  return '%' + text.replace(/[\\%_]/g, '\\$&') + '%';
}

// GET /api/listings?q=Porto
// Finds listings whose city (market), neighborhood (suburb or government_area) or country
// contains the search text, ignoring case. Returns the 24 most-reviewed matches and the total.
app.get('/api/listings', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.json({ query: q, total: 0, listings: [] });

  // $1 is filled in by the database driver, never pasted into the SQL text.
  const where = `
    WHERE market ILIKE $1 OR suburb ILIKE $1 OR government_area ILIKE $1 OR country ILIKE $1`;
  const params = [containsPattern(q)];

  try {
    const [count, rows] = await Promise.all([
      pool.query(`SELECT count(*)::int AS total FROM listings ${where}`, params),
      pool.query(`
        SELECT listing_id::text               AS "_id",
               name,
               listing_url,
               room_type,
               picture_url                    AS photo,
               price::float8                  AS price,   -- numeric comes back as text unless converted
               review_scores_rating           AS rating,  -- 0-100, NULL on listings with no scores
               number_of_reviews              AS reviews,
               market                         AS city,
               COALESCE(suburb, government_area) AS neighborhood,
               country_code
        FROM listings
        ${where}
        ORDER BY number_of_reviews DESC, listing_id
        LIMIT 24`, params)
    ]);
    res.json({ query: q, total: count.rows[0].total, listings: rows.rows });
  } catch (err) {
    console.error('Search failed:', err.message);
    res.status(500).json({ error: 'Search failed. Check the server terminal for details.' });
  }
});

// Unknown /api routes get JSON, not Express's HTML page.
app.use('/api', (req, res) => res.status(404).json({ error: 'No such API route.' }));

// One place for unexpected errors: log the details here, send the browser a plain message.
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The request body is too large.' });
  console.error(`${req.method} ${req.originalUrl} failed:`, err);
  res.status(500).json({ error: 'Something went wrong. Check the server terminal for details.' });
});

const PORT = process.env.PORT || 3000;

pool.query('SELECT 1').then(() => {
  // Clear out expired sessions now and every hour.
  const cleanUp = () => auth.deleteExpiredSessions().catch(err => console.error('Session clean-up failed:', err.message));
  cleanUp();
  setInterval(cleanUp, 60 * 60 * 1000).unref();

  app.listen(PORT, () => {
    const link = process.env.CODESPACE_NAME
      ? `https://${process.env.CODESPACE_NAME}-${PORT}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
      : `http://localhost:${PORT}`;
    console.log(`App is running. Open it here: ${link}`);
  });
}).catch(err => {
  console.error('Could not connect to PostgreSQL:', err.message);
  process.exit(1);
});
