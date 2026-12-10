// Passwords, login sessions and the session cookie.
//
// How signing in works:
//   1. On register or login the server makes a random token and sends it to the browser in an
//      HttpOnly cookie named "sid". Page JavaScript can't read HttpOnly cookies, so an injected
//      script can't steal the token.
//   2. The sessions table stores only the SHA-256 hash of the token, never the token itself.
//   3. On each request, loadSession hashes the cookie's token and looks it up. If the session
//      is found and not expired, req.user is the signed-in user.
const crypto = require('crypto');
const argon2 = require('argon2');
const { pool } = require('./db');

const COOKIE_NAME = 'sid';
const SESSION_DAYS = 7;                    // a session ends after 7 days without use
const RENEW_AFTER_MS = 60 * 60 * 1000;     // extend an active session at most once an hour
const MAX_FAILED_LOGINS = 5;               // then lock the account...
const LOCK_MINUTES = 15;                   // ...for this long

// ---------- passwords ----------
// argon2.hash uses argon2id with the settings its authors recommend and returns one string
// ("$argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>") that holds everything verify needs.
const hashPassword = password => argon2.hash(password);
const verifyPassword = (hash, password) => argon2.verify(hash, password);
const passwordNeedsRehash = hash => argon2.needsRehash(hash);

// Used when the email doesn't exist, so a failed login takes the same time either way and
// can't reveal which emails have accounts. Made once when the server starts.
const dummyHash = hashPassword(crypto.randomBytes(16).toString('hex'));
async function verifyAgainstDummy(password) {
  await verifyPassword(await dummyHash, password);
  return false;
}

// ---------- sessions ----------
const hashToken = token => crypto.createHash('sha256').update(token).digest();

// Start a session for a user. Returns the token to put in the cookie.
// Pass a transaction client to make it part of a bigger change (like registering).
async function createSession(userId, userAgent, db = pool) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at, user_agent)
     VALUES ($1, $2, now() + make_interval(days => $3), $4)`,
    [hashToken(token), userId, SESSION_DAYS, userAgent ? String(userAgent).slice(0, 300) : null]
  );
  return token;
}

const deleteExpiredSessions = () => pool.query('DELETE FROM sessions WHERE expires_at <= now()');

// ---------- the cookie ----------
function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1 && part.slice(0, eq).trim() === name) {
      try { return decodeURIComponent(part.slice(eq + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

const cookieOptions = req => ({
  httpOnly: true,
  sameSite: 'lax',     // not sent on cross-site form posts or background requests
  secure: req.secure,  // HTTPS-only when the site is served over HTTPS
  path: '/'
});

function setSessionCookie(req, res, token) {
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(req), maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000 });
}

function clearSessionCookie(req, res) {
  res.clearCookie(COOKIE_NAME, cookieOptions(req));
}

// ---------- middleware ----------
// Runs on every /api request. Sets req.user and req.sessionTokenHash when signed in.
async function loadSession(req, res, next) {
  try {
    const token = readCookie(req, COOKIE_NAME);
    if (!token) return next();
    const tokenHash = hashToken(token);
    const { rows } = await pool.query(
      `SELECT u.user_id, u.email, u.display_name, u.created_at, u.last_login_at,
              u.host_id, (u.host_id IS NOT NULL) AS is_host, s.last_seen_at
       FROM sessions s JOIN users u USING (user_id)
       WHERE s.token_hash = $1 AND s.expires_at > now() AND u.deleted_at IS NULL`,
      [tokenHash]
    );
    if (rows.length === 0) {
      clearSessionCookie(req, res); // expired or signed out elsewhere
      return next();
    }
    const { last_seen_at, ...user } = rows[0];
    req.user = user;
    req.sessionTokenHash = tokenHash;

    // Keep an active session alive: push the expiry out again, at most once an hour.
    if (Date.now() - last_seen_at.getTime() > RENEW_AFTER_MS) {
      await pool.query(
        `UPDATE sessions SET last_seen_at = now(), expires_at = now() + make_interval(days => $2)
         WHERE token_hash = $1`,
        [tokenHash, SESSION_DAYS]
      );
      setSessionCookie(req, res, token);
    }
    next();
  } catch (err) {
    next(err);
  }
}

// Put in front of routes that need a signed-in user.
function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
  next();
}

// Put in front of routes only hosts may use. req.user.host_id (from the session, never from the
// browser) says whose listings are theirs.
function requireHost(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
  if (!req.user.host_id) return res.status(403).json({ error: 'This needs a host account.' });
  next();
}

module.exports = {
  MAX_FAILED_LOGINS, LOCK_MINUTES,
  hashPassword, verifyPassword, passwordNeedsRehash, verifyAgainstDummy,
  createSession, deleteExpiredSessions,
  setSessionCookie, clearSessionCookie,
  loadSession, requireUser, requireHost
};
