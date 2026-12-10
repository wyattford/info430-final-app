// Bookings: reserving a stay, seeing your bookings, cancelling.
//
//   GET  /api/listings/:id/availability?from=&to=   booked nights of a listing (no sign-in)
//   POST /api/me/bookings                           book a stay
//   GET  /api/me/bookings                           your bookings, upcoming first
//   GET  /api/me/bookings/:id                       one of your bookings
//   POST /api/me/bookings/:id/cancel                cancel one before check-in
//
// No double bookings: the database itself refuses a confirmed booking that shares a night with
// another confirmed booking of the same listing (constraint bookings_no_overlap, migration 0003).
// That holds even when two people book at the same moment, so this file never checks for
// overlaps itself; it just turns the database's refusal (error 23P01) into a 409.
//
// Hosts can't book their own listings (checked inside the same INSERT). A host can also cancel
// bookings at their listings: see routes/host.js. cancelled_by says who cancelled.
//
// A stay covers the nights from check_in up to, not including, check_out. Dates are plain
// "YYYY-MM-DD" strings in and out. "Today" is the database server's date (CURRENT_DATE).
const express = require('express');
const { pool } = require('../db');
const auth = require('../auth');

const router = express.Router();
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

const isId = value => /^\d{1,18}$/.test(String(value));
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS_AHEAD = 730;   // check-in at most 2 years from today
const MAX_RANGE_DAYS = 366;   // availability is answered at most a year at a time

// "2027-01-10" -> the same string if it is a real date, else null.
function cleanDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(value + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === value ? value : null;
}
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

// The columns of a booking as the API sends them. Dates go out as text so no time zone can shift
// them a day; money goes out as numbers.
const BOOKING_COLUMNS = `
  b.booking_id::text           AS "_id",
  b.listing_id::text           AS listing_id,
  b.check_in::text             AS check_in,
  b.check_out::text            AS check_out,
  (b.check_out - b.check_in)   AS nights,
  b.guests,
  b.status,
  b.nightly_price::float8      AS nightly_price,
  b.cleaning_fee::float8       AS cleaning_fee,
  b.extra_guest_fee::float8    AS extra_guest_fee,
  b.total_price::float8        AS total_price,
  b.created_at,
  b.cancelled_at,
  b.cancelled_by`;

// A short card for the listing, like a search result, for lists of bookings.
const LISTING_CARD = `
  json_build_object(
    '_id', l.listing_id::text, 'name', l.name, 'photo', l.picture_url, 'room_type', l.room_type,
    'city', l.market, 'neighborhood', COALESCE(l.suburb, l.government_area), 'country_code', l.country_code
  ) AS listing`;

// ---------- availability (no sign-in) ----------

// GET /api/listings/:id/availability?from=2027-01-01&to=2027-02-01
// The confirmed bookings that touch the nights from `from` up to `to` (default: today, and a
// year after `from`), plus the listing's rules for a booking. Says nothing about who booked.
router.get('/listings/:id/availability', wrap(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Listing id must be a number.' });
  let from = null, to = null;
  if (req.query.from !== undefined && !(from = cleanDate(req.query.from))) {
    return res.status(400).json({ error: 'from must be a date like 2027-01-31.' });
  }
  if (req.query.to !== undefined && !(to = cleanDate(req.query.to))) {
    return res.status(400).json({ error: 'to must be a date like 2027-01-31.' });
  }
  if (from && to && daysBetween(from, to) < 1) return res.status(400).json({ error: 'to must be after from.' });
  if (from && to && daysBetween(from, to) > MAX_RANGE_DAYS) {
    return res.status(400).json({ error: `Ask for at most ${MAX_RANGE_DAYS} days at a time.` });
  }

  // $2/$3 may be NULL: then from = today, to = from + 365 days.
  const { rows: [listing] } = await pool.query(
    `SELECT l.listing_id::text AS listing_id, l.minimum_nights, l.maximum_nights, l.accommodates,
            r.from_date::text AS "from", r.to_date::text AS "to",
            COALESCE((
              SELECT json_agg(json_build_object('check_in', b.check_in::text, 'check_out', b.check_out::text)
                              ORDER BY b.check_in)
              FROM bookings b
              WHERE b.listing_id = l.listing_id AND b.status = 'confirmed'
                AND daterange(b.check_in, b.check_out, '[)') && daterange(r.from_date, r.to_date, '[)')
            ), '[]') AS booked
     FROM listings l
     CROSS JOIN LATERAL (SELECT COALESCE($2::date, CURRENT_DATE) AS from_date) f
     CROSS JOIN LATERAL (SELECT f.from_date, COALESCE($3::date, f.from_date + 365) AS to_date) r
     WHERE l.listing_id = $1`,
    [req.params.id, from, to]
  );
  if (!listing) return res.status(404).json({ error: 'No listing with that id.' });
  if (listing.to <= listing.from) return res.status(400).json({ error: 'to must be after from.' });
  if (daysBetween(listing.from, listing.to) > MAX_RANGE_DAYS) {
    return res.status(400).json({ error: `Ask for at most ${MAX_RANGE_DAYS} days at a time.` });
  }
  res.json(listing);
}));

// ---------- booking (signed in) ----------

// POST /api/me/bookings  { listing_id, check_in, check_out, guests }
// One INSERT ... SELECT reads the listing, checks its rules, works out the price and saves the
// booking. If the rules fail it inserts nothing; if the nights are taken the database refuses it.
router.post('/me/bookings', auth.requireUser, wrap(async (req, res) => {
  const body = req.body || {};
  if (!isId(body.listing_id)) return res.status(400).json({ error: 'listing_id must be a listing id.' });
  const checkIn = cleanDate(body.check_in);
  const checkOut = cleanDate(body.check_out);
  if (!checkIn || !checkOut) return res.status(400).json({ error: 'check_in and check_out must be dates like 2027-01-31.' });
  if (checkOut <= checkIn) return res.status(400).json({ error: 'check_out must be after check_in.' });
  const guests = body.guests === undefined ? 1 : body.guests;
  if (!Number.isInteger(guests) || guests < 1 || guests > 100) {
    return res.status(400).json({ error: 'guests must be a whole number from 1 up.' });
  }
  const listingId = String(body.listing_id);

  let rows;
  try {
    ({ rows } = await pool.query(
      `WITH stay AS (SELECT $3::date AS check_in, $4::date AS check_out, ($4::date - $3::date) AS nights)
       INSERT INTO bookings (listing_id, user_id, check_in, check_out, guests,
                             nightly_price, cleaning_fee, extra_guest_fee, total_price)
       SELECT l.listing_id, $2, s.check_in, s.check_out, $5::int,
              l.price, COALESCE(l.cleaning_fee, 0), l.extra_people,
              s.nights * (l.price + l.extra_people * GREATEST($5::int - l.guests_included, 0))
                + COALESCE(l.cleaning_fee, 0)
       FROM listings l, stay s
       WHERE l.listing_id = $1
         AND s.check_in >= CURRENT_DATE
         AND s.check_in <= CURRENT_DATE + ${MAX_DAYS_AHEAD}
         AND s.nights BETWEEN l.minimum_nights AND l.maximum_nights
         AND $5::int <= l.accommodates
         -- a host can't book their own listing (host_id is NULL for non-hosts, so they pass)
         AND l.host_id IS DISTINCT FROM (SELECT u.host_id FROM users u WHERE u.user_id = $2)
       RETURNING booking_id`,
      [listingId, req.user.user_id, checkIn, checkOut, guests]
    ));
  } catch (err) {
    if (err.code === '23P01') {   // exclusion_violation: bookings_no_overlap
      return res.status(409).json({ error: 'Those dates are already booked. Pick other dates.' });
    }
    throw err;
  }

  if (rows.length === 0) {
    // Nothing was inserted, so a rule failed. Find out which one, to tell the user.
    const { rows: [l] } = await pool.query(
      `SELECT minimum_nights, maximum_nights, accommodates,
              host_id IS NOT DISTINCT FROM $2::bigint AS is_yours,
              CURRENT_DATE::text AS today, (CURRENT_DATE + ${MAX_DAYS_AHEAD})::text AS latest
       FROM listings WHERE listing_id = $1`,
      [listingId, req.user.host_id]
    );
    if (!l) return res.status(404).json({ error: 'No listing with that id.' });
    if (req.user.host_id && l.is_yours) return res.status(403).json({ error: "You can't book your own listing." });
    const nights = daysBetween(checkIn, checkOut);
    let error = 'This stay could not be booked.';
    if (checkIn < l.today) error = "check_in can't be in the past.";
    else if (checkIn > l.latest) error = 'check_in can be at most 2 years from today.';
    else if (nights < l.minimum_nights) error = `This place needs a stay of at least ${l.minimum_nights} night${l.minimum_nights === 1 ? '' : 's'}.`;
    else if (nights > l.maximum_nights) error = `This place allows at most ${l.maximum_nights} nights.`;
    else if (guests > l.accommodates) error = `This place sleeps at most ${l.accommodates} guest${l.accommodates === 1 ? '' : 's'}.`;
    return res.status(400).json({ error });
  }

  const { rows: [booking] } = await pool.query(
    `SELECT ${BOOKING_COLUMNS}, ${LISTING_CARD}
     FROM bookings b JOIN listings l USING (listing_id)
     WHERE b.booking_id = $1`,
    [rows[0].booking_id]
  );
  res.status(201).json({ booking });
}));

// GET /api/me/bookings
// Upcoming and current stays first (soonest first), then past and cancelled ones (newest first).
router.get('/me/bookings', auth.requireUser, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${BOOKING_COLUMNS}, ${LISTING_CARD},
            (b.status = 'confirmed' AND b.check_out > CURRENT_DATE) AS upcoming
     FROM bookings b JOIN listings l USING (listing_id)
     WHERE b.user_id = $1
     ORDER BY upcoming DESC,
              CASE WHEN b.status = 'confirmed' AND b.check_out > CURRENT_DATE THEN b.check_in END ASC,
              b.check_in DESC`,
    [req.user.user_id]
  );
  res.json({ total: rows.length, bookings: rows });
}));

// GET /api/me/bookings/:id  - only your own; someone else's booking is a 404, same as a missing one.
router.get('/me/bookings/:id', auth.requireUser, wrap(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Booking id must be a number.' });
  const { rows: [booking] } = await pool.query(
    `SELECT ${BOOKING_COLUMNS}, ${LISTING_CARD}
     FROM bookings b JOIN listings l USING (listing_id)
     WHERE b.booking_id = $1 AND b.user_id = $2`,
    [req.params.id, req.user.user_id]
  );
  if (!booking) return res.status(404).json({ error: 'No booking with that id.' });
  res.json({ booking });
}));

// POST /api/me/bookings/:id/cancel
// Only a confirmed booking whose check-in is after today. Its nights become free again.
router.post('/me/bookings/:id/cancel', auth.requireUser, wrap(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Booking id must be a number.' });
  const { rows } = await pool.query(
    `UPDATE bookings SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'guest'
     WHERE booking_id = $1 AND user_id = $2 AND status = 'confirmed' AND check_in > CURRENT_DATE
     RETURNING booking_id`,
    [req.params.id, req.user.user_id]
  );
  if (rows.length === 0) {
    const { rows: [b] } = await pool.query(
      `SELECT status FROM bookings WHERE booking_id = $1 AND user_id = $2`,
      [req.params.id, req.user.user_id]
    );
    if (!b) return res.status(404).json({ error: 'No booking with that id.' });
    if (b.status === 'cancelled') return res.status(409).json({ error: 'This booking is already cancelled.' });
    return res.status(409).json({ error: 'A stay can only be cancelled before its check-in day.' });
  }
  const { rows: [booking] } = await pool.query(
    `SELECT ${BOOKING_COLUMNS}, ${LISTING_CARD}
     FROM bookings b JOIN listings l USING (listing_id) WHERE b.booking_id = $1`,
    [rows[0].booking_id]
  );
  res.json({ booking });
}));

module.exports = router;
// Shared with routes/host.js so both describe a booking the same way.
module.exports.BOOKING_COLUMNS = BOOKING_COLUMNS;
module.exports.LISTING_CARD = LISTING_CARD;
