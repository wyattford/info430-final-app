// The server: serves the website built from web/src/ and answers /api/... requests by querying PostgreSQL.
// The browser never talks to the database directly.
// The database is the airbnb listings converted to tables (see scripts/postgres/schema.sql),
// plus the app's own tables (see scripts/postgres/migrations.sql).
require('dotenv').config();
const path = require('path');
const express = require('express');
const { pool } = require('./db');
const auth = require('./auth');
const accountRoutes = require('./routes/account');
const listingRoutes = require('./routes/listings');
const bookmarkRoutes = require('./routes/bookmarks');
const bookingRoutes = require('./routes/bookings');
const hostRoutes = require('./routes/host');
const messageRoutes = require('./routes/messages');

const app = express();
app.use(express.json({ limit: '10kb' }));

// Requests that change something must send JSON. A form on another website can't send JSON
// to us, so together with the SameSite cookie this blocks cross-site requests made in a user's name.
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.is('application/json')) return next();
  res.status(415).json({ error: 'Send the request body as JSON (Content-Type: application/json).' });
});

// Every /api request: if the browser has a valid session cookie, req.user is the signed-in user.
app.use('/api', auth.loadSession);
app.use('/api', accountRoutes);
app.use('/api', listingRoutes);
app.use('/api', bookmarkRoutes);
app.use('/api', bookingRoutes);
app.use('/api', hostRoutes);
app.use('/api', messageRoutes);

// Unknown /api routes get JSON, not Express's HTML page.
app.use('/api', (req, res) => res.status(404).json({ error: 'No such API route.' }));

// The website: the Svelte pages in web/src/, built into web/build/ by `npm run build`. Every other
// address (/stays/123, /inbox, ...) gets build/200.html, and the browser shows the right page.
const SITE = path.join(__dirname, 'web', 'build');
app.use(express.static(SITE));
app.get('*', (req, res) => res.sendFile('200.html', { root: SITE }, err => {
  if (err) res.status(500).send('The website has not been built yet. Run: npm run build');
}));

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
