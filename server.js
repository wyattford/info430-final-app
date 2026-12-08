// The server: serves the page in public/ and answers /api/... requests by querying PostgreSQL.
// The browser never talks to the database directly.
// The database is the airbnb listings converted to tables (see scripts/postgres/schema.sql).
require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');

const app = express();
app.use(express.json());
app.use(express.static('public'));

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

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

const PORT = process.env.PORT || 3000;

pool.query('SELECT 1').then(() => {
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
