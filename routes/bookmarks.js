// Bookmarks: the stays a signed-in user has saved.
// Every route here needs a signed-in user, and always uses req.user.user_id from the session,
// never a user id sent by the browser, so nobody can read or change someone else's list.
//
//   GET    /api/me/bookmarks              your saved stays, newest first
//   PUT    /api/me/bookmarks/:listingId   save a stay (optional body { "note": "..." })
//   DELETE /api/me/bookmarks/:listingId   remove a stay from your list
//
// PUT and DELETE must be sent with Content-Type: application/json (see server.js), even with
// an empty body: send "{}".
const express = require('express');
const { pool } = require('../db');
const auth = require('../auth');

const router = express.Router();
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

// Listing ids are whole numbers (bigint). Anything else can't be a listing.
const isListingId = value => /^\d{1,18}$/.test(value);

// GET /api/me/bookmarks
// The same card fields the search returns, plus the note and when it was saved.
router.get('/me/bookmarks', auth.requireUser, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT l.listing_id::text                    AS "_id",
            l.name,
            l.listing_url,
            l.room_type,
            l.picture_url                         AS photo,
            l.price::float8                       AS price,
            l.review_scores_rating                AS rating,
            l.number_of_reviews                   AS reviews,
            l.market                              AS city,
            COALESCE(l.suburb, l.government_area) AS neighborhood,
            l.country_code,
            b.note,
            b.created_at                          AS saved_at
     FROM bookmarks b
     JOIN listings l USING (listing_id)
     WHERE b.user_id = $1
     ORDER BY b.created_at DESC`,
    [req.user.user_id]
  );
  res.json({ total: rows.length, bookmarks: rows });
}));

// PUT /api/me/bookmarks/:listingId   { "note": "..." }  (note is optional)
// Saving twice is fine: the stay stays saved once. If the body has a note, it replaces the old
// one ("" or null clears it); with no note in the body, an existing note is kept.
router.put('/me/bookmarks/:listingId', auth.requireUser, wrap(async (req, res) => {
  const { listingId } = req.params;
  if (!isListingId(listingId)) return res.status(400).json({ error: 'Listing id must be a number.' });

  const body = req.body || {};
  const noteGiven = Object.prototype.hasOwnProperty.call(body, 'note');
  let note = null;
  if (noteGiven && body.note !== null) {
    if (typeof body.note !== 'string') return res.status(400).json({ error: 'Note must be text.' });
    note = body.note.trim() || null;
    if (note && note.length > 500) return res.status(400).json({ error: 'Note must be 500 characters or fewer.' });
  }

  try {
    // xmax = 0 is true only for a row this statement inserted, so it tells new saves from repeats.
    const { rows } = await pool.query(
      `INSERT INTO bookmarks (user_id, listing_id, note)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, listing_id) DO UPDATE
         SET note = CASE WHEN $4 THEN EXCLUDED.note ELSE bookmarks.note END
       RETURNING listing_id::text AS "_id", note, created_at AS saved_at, (xmax = 0) AS created`,
      [req.user.user_id, listingId, note, noteGiven]
    );
    const { created, ...bookmark } = rows[0];
    res.status(created ? 201 : 200).json({ bookmark });
  } catch (err) {
    // 23503 = foreign key broken: there is no listing with this id.
    if (err.code === '23503') return res.status(404).json({ error: 'No listing with that id.' });
    throw err;
  }
}));

// DELETE /api/me/bookmarks/:listingId
// Removing a stay that isn't saved is a 404, so the page can tell a typo from success.
router.delete('/me/bookmarks/:listingId', auth.requireUser, wrap(async (req, res) => {
  const { listingId } = req.params;
  if (!isListingId(listingId)) return res.status(400).json({ error: 'Listing id must be a number.' });
  const { rowCount } = await pool.query(
    'DELETE FROM bookmarks WHERE user_id = $1 AND listing_id = $2',
    [req.user.user_id, listingId]
  );
  if (rowCount === 0) return res.status(404).json({ error: 'That stay is not in your bookmarks.' });
  res.json({ ok: true });
}));

module.exports = router;
