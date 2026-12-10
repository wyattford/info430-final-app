// The server: serves the page in public/ and answers /api/... requests by querying PostgreSQL.
// The browser never talks to the database directly.
// The database is the airbnb listings converted to tables (see scripts/postgres/schema.sql),
// plus the app's own tables (see scripts/postgres/migrations.sql).
require('dotenv').config();
const express = require('express');
const { pool } = require('./db');
const auth = require('./auth');
const accountRoutes = require('./routes/account');
const bookmarkRoutes = require('./routes/bookmarks');
const bookingRoutes = require('./routes/bookings');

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
app.use('/api', bookmarkRoutes);
app.use('/api', bookingRoutes);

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

// GET /api/listings/:id
// Everything the stay page needs about one listing: its details, its host, its amenities, its
// 10 newest reviews, and (only if you are signed in) whether you have bookmarked it.
// No sign-in needed. 400 if the id isn't a number, 404 if there is no such listing.
app.get('/api/listings/:id', async (req, res) => {
  const id = req.params.id;
  if (!/^\d{1,18}$/.test(id)) return res.status(400).json({ error: 'Listing id must be a number.' });

  try {
    const [listing, amenities, reviews, bookmark] = await Promise.all([
      pool.query(`
        SELECT l.listing_id::text                    AS "_id",
               l.name, l.listing_url, l.picture_url AS photo,
               l.summary, l.space, l.description, l.neighborhood_overview, l.notes,
               l.transit, l.access, l.interaction, l.house_rules,
               l.property_type, l.room_type, l.bed_type, l.cancellation_policy,
               l.accommodates, l.bedrooms, l.beds,
               l.bathrooms::float8                   AS bathrooms,
               l.minimum_nights, l.maximum_nights,
               -- money is numeric in Postgres; ::float8 sends it as a number, not text
               l.price::float8                       AS price,
               l.weekly_price::float8                AS weekly_price,
               l.monthly_price::float8               AS monthly_price,
               l.security_deposit::float8            AS security_deposit,
               l.cleaning_fee::float8                AS cleaning_fee,
               l.extra_people::float8                AS extra_people,
               l.guests_included,
               l.street, COALESCE(l.suburb, l.government_area) AS neighborhood,
               l.market AS city, l.country, l.country_code,
               l.latitude, l.longitude, l.is_location_exact,
               l.availability_30, l.availability_365,
               l.number_of_reviews AS reviews_count,
               l.review_scores_rating        AS rating,          -- 0-100
               l.review_scores_accuracy      AS score_accuracy,  -- the rest are 0-10
               l.review_scores_cleanliness   AS score_cleanliness,
               l.review_scores_checkin       AS score_checkin,
               l.review_scores_communication AS score_communication,
               l.review_scores_location      AS score_location,
               l.review_scores_value         AS score_value,
               l.first_review, l.last_review, l.last_scraped,
               json_build_object(
                 'host_id', h.host_id::text, 'name', h.host_name, 'url', h.host_url,
                 'location', h.host_location, 'about', h.host_about,
                 'response_time', h.host_response_time, 'response_rate', h.host_response_rate,
                 'is_superhost', h.host_is_superhost, 'identity_verified', h.host_identity_verified,
                 'listings_count', h.host_listings_count, 'picture', h.host_picture_url
               ) AS host
        FROM listings l
        JOIN hosts h USING (host_id)
        WHERE l.listing_id = $1`, [id]),
      pool.query(`
        SELECT a.name
        FROM listing_amenities la JOIN amenities a USING (amenity_id)
        WHERE la.listing_id = $1
        ORDER BY a.name`, [id]),
      pool.query(`
        SELECT r.review_id::text AS "_id", r.review_date AS date, rv.reviewer_name AS reviewer, r.comments
        FROM reviews r JOIN reviewers rv USING (reviewer_id)
        WHERE r.listing_id = $1
        ORDER BY r.review_date DESC, r.review_id DESC
        LIMIT 10`, [id]),
      // Signed out: skip the query and report null. The user id comes from the session cookie.
      req.user
        ? pool.query('SELECT 1 FROM bookmarks WHERE user_id = $1 AND listing_id = $2', [req.user.user_id, id])
        : null
    ]);

    if (listing.rowCount === 0) return res.status(404).json({ error: 'No listing with that id.' });
    res.json({
      listing: {
        ...listing.rows[0],
        amenities: amenities.rows.map(a => a.name),
        latest_reviews: reviews.rows,
        bookmarked: bookmark ? bookmark.rowCount > 0 : null
      }
    });
  } catch (err) {
    console.error('Listing lookup failed:', err.message);
    res.status(500).json({ error: 'Could not load that listing. Check the server terminal for details.' });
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
