// Account endpoints: register, sign in and out, view and change your account, close it.
// Accounts are never deleted (migration 0005): closing one marks it closed and keeps its history.
// Every response is JSON. Errors look like { "error": "..." }.
// Nothing here ever sends a password hash or a session token in a response body.
const express = require('express');
const { pool, transaction } = require('../db');
const auth = require('../auth');

const router = express.Router();

// Express 4 doesn't catch errors thrown in async handlers; this passes them to the error handler.
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

// ---------- checking input ----------
class InputError extends Error {}

function cleanEmail(value) {
  const email = typeof value === 'string' ? value.trim() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new InputError('Enter a valid email address.');
  }
  return email;
}
function cleanDisplayName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length < 1 || name.length > 80) throw new InputError('Display name must be 1 to 80 characters.');
  return name;
}
function cleanNewPassword(value) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) {
    throw new InputError('Password must be 8 to 128 characters.');
  }
  return value;
}
const givenPassword = value => (typeof value === 'string' && value.length <= 1024 ? value : '');

// Postgres error 23505 = a unique rule was broken; here that means the email is taken.
const isEmailTaken = err => err.code === '23505' && err.constraint === 'users_email_lower_key';

// host_id links a host's account to their listings (NULL for everyone else); see migration 0004.
const USER_COLUMNS = 'user_id, email, display_name, created_at, last_login_at, host_id, (host_id IS NOT NULL) AS is_host';

// ---------- register, sign in, sign out ----------

// POST /api/auth/register  { email, display_name, password }
router.post('/auth/register', wrap(async (req, res) => {
  const email = cleanEmail(req.body.email);
  const displayName = cleanDisplayName(req.body.display_name);
  const password = cleanNewPassword(req.body.password);
  const passwordHash = await auth.hashPassword(password); // slow on purpose; do it before the transaction

  try {
    const { user, token } = await transaction(async db => {
      const { rows: [user] } = await db.query(
        `INSERT INTO users (email, display_name, last_login_at) VALUES ($1, $2, now())
         RETURNING ${USER_COLUMNS}`,
        [email, displayName]
      );
      await db.query('INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2)',
        [user.user_id, passwordHash]);
      const token = await auth.createSession(user.user_id, req.get('user-agent'), db);
      return { user, token };
    });
    auth.setSessionCookie(req, res, token);
    res.status(201).json({ user });
  } catch (err) {
    if (isEmailTaken(err)) return res.status(409).json({ error: 'An account with that email already exists.' });
    throw err;
  }
}));

// POST /api/auth/login  { email, password }
router.post('/auth/login', wrap(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  const password = givenPassword(req.body.password);
  const wrong = () => res.status(401).json({ error: 'Email or password is incorrect.' });

  const { rows: [account] } = await pool.query(
    `SELECT u.user_id, c.password_hash, c.locked_until
     FROM users u JOIN user_credentials c USING (user_id)
     WHERE lower(u.email) = lower($1) AND u.deleted_at IS NULL`,   // closed accounts can't sign in
    [email]
  );
  if (!account) {
    await auth.verifyAgainstDummy(password); // take as long as a real check
    return wrong();
  }
  if (account.locked_until && account.locked_until > new Date()) {
    const minutes = Math.ceil((account.locked_until - Date.now()) / 60000);
    return res.status(423).json({ error: `Too many failed sign-ins. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` });
  }

  if (!(await auth.verifyPassword(account.password_hash, password))) {
    // Count the failure. After a lock has run out, counting starts again from 1.
    await pool.query(
      `UPDATE user_credentials c
       SET failed_login_attempts = n.attempts,
           locked_until = CASE WHEN n.attempts >= $2 THEN now() + make_interval(mins => $3) END
       FROM (SELECT CASE WHEN locked_until <= now() THEN 1 ELSE failed_login_attempts + 1 END AS attempts
             FROM user_credentials WHERE user_id = $1) n
       WHERE c.user_id = $1`,
      [account.user_id, auth.MAX_FAILED_LOGINS, auth.LOCK_MINUTES]
    );
    return wrong();
  }

  const newHash = auth.passwordNeedsRehash(account.password_hash) ? await auth.hashPassword(password) : null;
  const { user, token } = await transaction(async db => {
    await db.query(
      `UPDATE user_credentials
       SET failed_login_attempts = 0, locked_until = NULL,
           password_hash = COALESCE($2, password_hash)
       WHERE user_id = $1`,
      [account.user_id, newHash]
    );
    await db.query('DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()', [account.user_id]);
    const { rows: [user] } = await db.query(
      `UPDATE users SET last_login_at = now() WHERE user_id = $1 RETURNING ${USER_COLUMNS}`,
      [account.user_id]
    );
    const token = await auth.createSession(user.user_id, req.get('user-agent'), db);
    return { user, token };
  });
  auth.setSessionCookie(req, res, token);
  res.json({ user });
}));

// POST /api/auth/logout  - ends this browser's session (fine to call when not signed in)
router.post('/auth/logout', wrap(async (req, res) => {
  if (req.sessionTokenHash) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [req.sessionTokenHash]);
  auth.clearSessionCookie(req, res);
  res.json({ ok: true });
}));

// POST /api/auth/logout-all  - ends every session for this user, on every device
router.post('/auth/logout-all', auth.requireUser, wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM sessions WHERE user_id = $1', [req.user.user_id]);
  auth.clearSessionCookie(req, res);
  res.json({ ok: true, sessions_ended: rowCount });
}));

// ---------- your account ----------

// GET /api/me
router.get('/me', auth.requireUser, (req, res) => res.json({ user: req.user }));

// PATCH /api/me  { display_name?, email? }
router.patch('/me', auth.requireUser, wrap(async (req, res) => {
  const { display_name, email } = req.body;
  if (display_name === undefined && email === undefined) {
    throw new InputError('Send display_name and/or email to change.');
  }
  try {
    const { rows: [user] } = await pool.query(
      `UPDATE users SET display_name = COALESCE($2, display_name), email = COALESCE($3, email)
       WHERE user_id = $1 RETURNING ${USER_COLUMNS}`,
      [req.user.user_id,
       display_name === undefined ? null : cleanDisplayName(display_name),
       email === undefined ? null : cleanEmail(email)]
    );
    res.json({ user });
  } catch (err) {
    if (isEmailTaken(err)) return res.status(409).json({ error: 'An account with that email already exists.' });
    throw err;
  }
}));

// Check the signed-in user's current password (for changing it or deleting the account).
async function checkCurrentPassword(userId, password) {
  const { rows: [c] } = await pool.query('SELECT password_hash FROM user_credentials WHERE user_id = $1', [userId]);
  return Boolean(c) && auth.verifyPassword(c.password_hash, givenPassword(password));
}

// POST /api/me/password  { current_password, new_password }
// Signs out every other session, so a stolen session stops working.
router.post('/me/password', auth.requireUser, wrap(async (req, res) => {
  const newPassword = cleanNewPassword(req.body.new_password);
  if (!(await checkCurrentPassword(req.user.user_id, req.body.current_password))) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  const newHash = await auth.hashPassword(newPassword);
  const ended = await transaction(async db => {
    await db.query(
      'UPDATE user_credentials SET password_hash = $2, password_updated_at = now() WHERE user_id = $1',
      [req.user.user_id, newHash]
    );
    const { rowCount } = await db.query(
      'DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2',
      [req.user.user_id, req.sessionTokenHash]
    );
    return rowCount;
  });
  res.json({ ok: true, other_sessions_ended: ended });
}));

// GET /api/me/sessions  - where you're signed in
router.get('/me/sessions', auth.requireUser, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT created_at, last_seen_at, expires_at, user_agent, token_hash = $2 AS current
     FROM sessions WHERE user_id = $1 AND expires_at > now()
     ORDER BY last_seen_at DESC`,
    [req.user.user_id, req.sessionTokenHash]
  );
  res.json({ sessions: rows });
}));

// DELETE /api/me  { password }
// Closes the account. Nothing is deleted: the account is marked closed (it can't sign in, and its
// email can be used for a new account), its upcoming bookings are cancelled (cancelled_by 'guest'),
// and it is signed out everywhere. Past bookings and messages stay as they were.
router.delete('/me', auth.requireUser, wrap(async (req, res) => {
  if (!(await checkCurrentPassword(req.user.user_id, req.body.password))) {
    return res.status(401).json({ error: 'Password is incorrect.' });
  }
  const cancelled = await transaction(async db => {
    await db.query('UPDATE users SET deleted_at = now() WHERE user_id = $1', [req.user.user_id]);
    const { rowCount } = await db.query(
      `UPDATE bookings SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'guest'
       WHERE user_id = $1 AND status = 'confirmed' AND check_in > CURRENT_DATE`,
      [req.user.user_id]
    );
    await db.query('DELETE FROM sessions WHERE user_id = $1', [req.user.user_id]);
    return rowCount;
  });
  auth.clearSessionCookie(req, res);
  res.json({ ok: true, bookings_cancelled: cancelled });
}));

// Turn bad input into a 400 with its message; let anything else reach the main error handler.
router.use((err, req, res, next) => {
  if (err instanceof InputError) return res.status(400).json({ error: err.message });
  next(err);
});

module.exports = router;
