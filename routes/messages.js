// Messages between a booking's guest and the host of its listing. One thread per booking.
//
//   GET  /api/bookings/:id/messages?after=   the thread, oldest first
//   POST /api/bookings/:id/messages          send { "body": "..." }
//   POST /api/bookings/:id/messages/read     mark the other side's messages as read
//   GET  /api/me/messages                    your threads, as guest or host, newest first
//
// Who you are in a thread comes only from your session: you are its guest if the booking is
// yours (bookings.user_id), its host if the listing is yours (listings.host_id). Anyone else gets
// a 404, the same as a missing booking. Hosts can't book their own listings, so nobody is both.
//
// A thread is open while its booking is confirmed, it is at most 30 days after check-out, and the
// guest's account is still open. After that it can still be read, but nobody can send. The send is one
// INSERT ... SELECT that checks all of this, so the check and the save can't be split apart.
// Messages are never edited or deleted (the database refuses; see migration 0005).
const express = require('express');
const { pool } = require('../db');
const auth = require('../auth');
const { LISTING_CARD } = require('./bookings');

const router = express.Router();
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

const OPEN_DAYS_AFTER_CHECKOUT = 30;
const MAX_BODY = 2000;
const isId = value => /^\d{1,18}$/.test(String(value));

// SQL pieces. Give them the $ numbers holding your user_id and your host_id (NULL if you aren't a
// host), both taken from the session. They expect "bookings b JOIN listings l".
const IS_PARTICIPANT = (userId, hostId) => `(b.user_id = ${userId} OR l.host_id = ${hostId}::bigint)`;
const MY_ROLE = userId => `(CASE WHEN b.user_id = ${userId} THEN 'guest' ELSE 'host' END)`;
const IS_OPEN = `(b.status = 'confirmed' AND CURRENT_DATE <= b.check_out + ${OPEN_DAYS_AFTER_CHECKOUT}
  AND NOT EXISTS (SELECT 1 FROM users closed WHERE closed.user_id = b.user_id AND closed.deleted_at IS NOT NULL))`;

// Message columns; "mine" is true for messages you sent.
const MESSAGE_COLUMNS = (role) => `
  m.message_id::text AS "_id", m.sender_role, (m.sender_role = ${role}) AS mine,
  m.body, m.created_at, m.read_at`;

// The thread's booking as you see it, or undefined if it isn't yours.
async function findThread(bookingId, user) {
  const { rows: [thread] } = await pool.query(
    `SELECT b.booking_id::text AS booking_id, ${MY_ROLE('$2')} AS your_role, ${IS_OPEN} AS can_send,
            b.status, b.check_in::text AS check_in, b.check_out::text AS check_out,
            (b.check_out + ${OPEN_DAYS_AFTER_CHECKOUT})::text AS open_until,
            (gu.deleted_at IS NOT NULL) AS guest_account_closed,
            -- the other side: the host's name from the Airbnb data, or the guest's display name
            CASE WHEN b.user_id = $2 THEN h.host_name ELSE gu.display_name END AS with_name,
            ${LISTING_CARD}
     FROM bookings b
     JOIN listings l USING (listing_id)
     JOIN hosts h ON h.host_id = l.host_id
     JOIN users gu ON gu.user_id = b.user_id
     WHERE b.booking_id = $1 AND ${IS_PARTICIPANT('$2', '$3')}`,
    [bookingId, user.user_id, user.host_id]
  );
  return thread;
}
const notFound = res => res.status(404).json({ error: 'No booking with that id for you.' });

// ---------- GET /api/bookings/:id/messages?after=<message id> ----------
// The thread, oldest first. With ?after=, only messages newer than that one: the page can ask
// every few seconds with the last id it has, to pick up new messages.
router.get('/bookings/:id/messages', auth.requireUser, wrap(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Booking id must be a number.' });
  const after = req.query.after === undefined ? '0' : req.query.after;
  if (!isId(after)) return res.status(400).json({ error: 'after must be a message id.' });

  const thread = await findThread(req.params.id, req.user);
  if (!thread) return notFound(res);
  const { rows } = await pool.query(
    `SELECT ${MESSAGE_COLUMNS('$2')}
     FROM messages m
     WHERE m.booking_id = $1 AND m.message_id > $3
     ORDER BY m.message_id`,
    [req.params.id, thread.your_role, after]
  );
  res.json({ ...thread, messages: rows });
}));

// ---------- POST /api/bookings/:id/messages  { "body": "..." } ----------
router.post('/bookings/:id/messages', auth.requireUser, wrap(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Booking id must be a number.' });
  const raw = (req.body || {}).body;
  const body = typeof raw === 'string' ? raw.trim() : '';
  if (!body) return res.status(400).json({ error: 'Write a message first.' });
  if (body.length > MAX_BODY) return res.status(400).json({ error: `A message can be at most ${MAX_BODY} characters.` });

  // Inserts only if you are in this booking and its thread is open; otherwise inserts nothing.
  const { rows: [message] } = await pool.query(
    `INSERT INTO messages (booking_id, sender_role, body)
     SELECT b.booking_id, ${MY_ROLE('$2')}, $4
     FROM bookings b JOIN listings l USING (listing_id)
     WHERE b.booking_id = $1 AND ${IS_PARTICIPANT('$2', '$3')} AND ${IS_OPEN}
     RETURNING message_id::text AS "_id", sender_role, true AS mine, body, created_at, read_at`,
    [req.params.id, req.user.user_id, req.user.host_id, body]
  );
  if (message) return res.status(201).json({ message });

  const thread = await findThread(req.params.id, req.user);
  if (!thread) return notFound(res);
  const why = thread.status === 'cancelled' ? 'this booking was cancelled'
    : thread.guest_account_closed ? 'the guest closed their account'
    : `it has been more than ${OPEN_DAYS_AFTER_CHECKOUT} days since check-out`;
  res.status(409).json({ error: `This conversation is closed: ${why}.` });
}));

// ---------- POST /api/bookings/:id/messages/read ----------
// Marks every unread message from the other side as read. Works on closed threads too.
router.post('/bookings/:id/messages/read', auth.requireUser, wrap(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Booking id must be a number.' });
  const thread = await findThread(req.params.id, req.user);
  if (!thread) return notFound(res);
  const { rowCount } = await pool.query(
    `UPDATE messages SET read_at = now()
     WHERE booking_id = $1 AND sender_role <> $2 AND read_at IS NULL`,
    [req.params.id, thread.your_role]
  );
  res.json({ ok: true, marked_read: rowCount });
}));

// ---------- GET /api/me/messages ----------
// Your inbox: every booking thread with at least one message, whether you are its guest or its
// host, with the last message and how many of the other side's messages you haven't read.
// Newest activity first.
router.get('/me/messages', auth.requireUser, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT b.booking_id::text AS booking_id, ${MY_ROLE('$1')} AS your_role, ${IS_OPEN} AS can_send,
            b.status, b.check_in::text AS check_in, b.check_out::text AS check_out,
            CASE WHEN b.user_id = $1 THEN h.host_name ELSE gu.display_name END AS with_name,
            ${LISTING_CARD},
            json_build_object('_id', last.message_id::text, 'sender_role', last.sender_role,
                              'mine', last.sender_role = ${MY_ROLE('$1')},
                              'body', last.body, 'created_at', last.created_at) AS last_message,
            (SELECT count(*)::int FROM messages u
             WHERE u.booking_id = b.booking_id AND u.sender_role <> ${MY_ROLE('$1')} AND u.read_at IS NULL) AS unread
     FROM bookings b
     JOIN listings l USING (listing_id)
     JOIN hosts h ON h.host_id = l.host_id
     JOIN users gu ON gu.user_id = b.user_id
     CROSS JOIN LATERAL (
       SELECT m.message_id, m.sender_role, m.body, m.created_at FROM messages m
       WHERE m.booking_id = b.booking_id ORDER BY m.message_id DESC LIMIT 1
     ) last
     WHERE ${IS_PARTICIPANT('$1', '$2')}
     ORDER BY last.message_id DESC`,
    [req.user.user_id, req.user.host_id]
  );
  const unread = rows.reduce((sum, t) => sum + t.unread, 0);
  res.json({ total: rows.length, unread, threads: rows });
}));

module.exports = router;
