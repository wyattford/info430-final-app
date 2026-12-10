// Host endpoints: a host's own listings and the bookings at them.
//
//   GET  /api/host/listings               your listings, with their upcoming bookings
//   GET  /api/host/bookings               bookings at your listings (filters, pages)
//   GET  /api/host/bookings/:id           one booking at your listings
//   POST /api/host/bookings/:id/cancel    cancel a guest's booking before check-in
//
// Every route needs a host account (auth.requireHost). "Your listings" always means the listings
// whose host_id is the signed-in user's host_id, from the session; nothing the browser sends can
// change that. A booking at someone else's listing is a 404, the same as a missing one.
// Guests appear by display name only: hosts never see a guest's email.
// A host is still a normal user: their own trips are at /api/me/bookings.
const express = require('express');
const { pool } = require('../db');
const auth = require('../auth');
const { BOOKING_COLUMNS, LISTING_CARD } = require('./bookings');
const { CURRENCY_SQL } = require('./listings');

const router = express.Router();
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
class InputError extends Error {}

router.use('/host', auth.requireHost);

const isId = value => /^\d{1,18}$/.test(String(value));
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 100;

// One text value from the query string, or null.
function one(query, name) {
  const v = query[name];
  if (v === undefined || v === '') return null;
  if (typeof v !== 'string' || v.length > 100) throw new InputError(`${name} must be one value.`);
  return v.trim();
}
function wholeNumber(query, name, min, max) {
  const v = one(query, name);
  if (v === null) return null;
  if (!/^\d{1,6}$/.test(v) || Number(v) < min || Number(v) > max) {
    throw new InputError(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return Number(v);
}

// The guest, as a host may see them.
const GUEST = `json_build_object('display_name', u.display_name) AS guest`;

// "Upcoming" = confirmed and not yet checked out (so a stay in progress counts).
const UPCOMING_SQL = `(b.status = 'confirmed' AND b.check_out > CURRENT_DATE)`;

// ---------- GET /api/host/listings ----------
// Your listings, most reviewed first, each with how many upcoming bookings it has and the next
// check-in date.
router.get('/host/listings', wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT l.listing_id::text                    AS "_id",
            l.name,
            l.listing_url,
            l.room_type,
            l.property_type,
            l.picture_url                         AS photo,
            l.price::float8                       AS price,
            ${CURRENCY_SQL}                       AS currency,
            l.accommodates,
            l.beds,
            l.review_scores_rating                AS rating,
            l.number_of_reviews                   AS reviews,
            l.market                              AS city,
            COALESCE(l.suburb, l.government_area) AS neighborhood,
            l.country_code,
            count(b.booking_id)::int              AS upcoming_bookings,
            min(b.check_in)::text                 AS next_check_in
     FROM listings l
     LEFT JOIN bookings b ON b.listing_id = l.listing_id AND ${UPCOMING_SQL}
     WHERE l.host_id = $1
     GROUP BY l.listing_id
     ORDER BY l.number_of_reviews DESC, l.listing_id`,
    [req.user.host_id]
  );
  res.json({ total: rows.length, listings: rows });
}));

// ---------- GET /api/host/bookings ----------
// ?listing_id=  only this listing (it must be yours)
// ?status=      confirmed | cancelled
// ?when=        upcoming (confirmed, not yet checked out) | past (checked out)
// ?page= ?limit=
// Upcoming stays first (soonest first), then the rest (newest check-in first).
const BOOKING_PARAMS = ['listing_id', 'status', 'when', 'page', 'limit'];

router.get('/host/bookings', wrap(async (req, res) => {
  const query = req.query;
  const unknown = Object.keys(query).filter(k => !BOOKING_PARAMS.includes(k));
  if (unknown.length) throw new InputError(`Unknown option: ${unknown.join(', ')}.`);
  const listingId = one(query, 'listing_id');
  const status = one(query, 'status');
  const when = one(query, 'when');
  const page = wholeNumber(query, 'page', 1, 100000) || 1;
  const limit = wholeNumber(query, 'limit', 1, MAX_LIMIT) || DEFAULT_LIMIT;
  if (listingId !== null && !isId(listingId)) throw new InputError('listing_id must be a number.');
  if (status !== null && !['confirmed', 'cancelled'].includes(status)) {
    throw new InputError('status must be confirmed or cancelled.');
  }
  if (when !== null && !['upcoming', 'past'].includes(when)) throw new InputError('when must be upcoming or past.');

  const params = [req.user.host_id];
  const add = value => { params.push(value); return '$' + params.length; };
  const where = ['l.host_id = $1'];
  if (listingId) where.push(`b.listing_id = ${add(listingId)}`);
  if (status) where.push(`b.status = ${add(status)}`);
  if (when === 'upcoming') where.push(UPCOMING_SQL);
  if (when === 'past') where.push('b.check_out <= CURRENT_DATE');

  const from = `FROM bookings b JOIN listings l USING (listing_id) JOIN users u ON u.user_id = b.user_id
                WHERE ${where.join(' AND ')}`;
  const countParams = [...params];   // copied before LIMIT and OFFSET add theirs below
  const [count, rows] = await Promise.all([
    pool.query(`SELECT count(*)::int AS total ${from}`, countParams),
    pool.query(`
      SELECT ${BOOKING_COLUMNS}, ${LISTING_CARD}, ${GUEST}, ${UPCOMING_SQL} AS upcoming
      ${from}
      ORDER BY upcoming DESC,
               CASE WHEN ${UPCOMING_SQL} THEN b.check_in END ASC,
               b.check_in DESC, b.booking_id
      LIMIT ${add(limit)} OFFSET ${add((page - 1) * limit)}`, params)
  ]);
  const total = count.rows[0].total;
  res.json({ total, page, limit, pages: Math.ceil(total / limit), bookings: rows.rows });
}));

// ---------- GET /api/host/bookings/:id ----------
router.get('/host/bookings/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw new InputError('Booking id must be a number.');
  const { rows: [booking] } = await pool.query(
    `SELECT ${BOOKING_COLUMNS}, ${LISTING_CARD}, ${GUEST}, ${UPCOMING_SQL} AS upcoming
     FROM bookings b JOIN listings l USING (listing_id) JOIN users u ON u.user_id = b.user_id
     WHERE b.booking_id = $1 AND l.host_id = $2`,
    [req.params.id, req.user.host_id]
  );
  if (!booking) return res.status(404).json({ error: 'No booking with that id at your listings.' });
  res.json({ booking });
}));

// ---------- POST /api/host/bookings/:id/cancel ----------
// Same rule as a guest cancelling: a confirmed booking, before its check-in day. The nights
// become free again and the guest sees cancelled_by: "host".
router.post('/host/bookings/:id/cancel', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw new InputError('Booking id must be a number.');
  const { rows } = await pool.query(
    `UPDATE bookings b SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'host'
     FROM listings l
     WHERE b.booking_id = $1 AND l.listing_id = b.listing_id AND l.host_id = $2
       AND b.status = 'confirmed' AND b.check_in > CURRENT_DATE
     RETURNING b.booking_id`,
    [req.params.id, req.user.host_id]
  );
  if (rows.length === 0) {
    const { rows: [b] } = await pool.query(
      `SELECT b.status FROM bookings b JOIN listings l USING (listing_id)
       WHERE b.booking_id = $1 AND l.host_id = $2`,
      [req.params.id, req.user.host_id]
    );
    if (!b) return res.status(404).json({ error: 'No booking with that id at your listings.' });
    if (b.status === 'cancelled') return res.status(409).json({ error: 'This booking is already cancelled.' });
    return res.status(409).json({ error: 'A stay can only be cancelled before its check-in day.' });
  }
  const { rows: [booking] } = await pool.query(
    `SELECT ${BOOKING_COLUMNS}, ${LISTING_CARD}, ${GUEST}, ${UPCOMING_SQL} AS upcoming
     FROM bookings b JOIN listings l USING (listing_id) JOIN users u ON u.user_id = b.user_id
     WHERE b.booking_id = $1`,
    [rows[0].booking_id]
  );
  res.json({ booking });
}));

// Turn bad input into a 400 with its message; let anything else reach the main error handler.
router.use((err, req, res, next) => {
  if (err instanceof InputError) return res.status(400).json({ error: err.message });
  next(err);
});

module.exports = router;
