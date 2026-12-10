-- ============================================================================================
-- Migrations: every change to the app's own tables, oldest first. Run the whole file against
-- a database and it applies only the migrations that database hasn't had yet.
--
--   psql -d airbnb -f scripts/postgres/migrations.sql
--
-- Try changes on a copy first (this works while the app is running):
--   createdb airbnb_copy && pg_dump airbnb | psql -q -d airbnb_copy
--   (pg_dump must be the same version as the server or newer. If it says "server version
--   mismatch", use that version's copy, e.g. "$(brew --prefix postgresql@16)/bin/pg_dump".)
--   psql -d airbnb_copy -f scripts/postgres/migrations.sql
--   dropdb airbnb_copy                                    -- when you are done with the copy
--
-- How it works: schema_migrations records the id of each migration that has run. Each block
-- below checks for its id, runs inside its own transaction, and records itself at the end.
-- If any statement fails, psql stops and that migration is rolled back, so it can be fixed and
-- the file run again.
--
-- Rules for adding a migration:
--   * Add a new block at the END with the next number. Copy the template at the bottom.
--   * Never edit or reorder a block that has already been run on a database someone uses;
--     write a new migration that changes it instead.
--   * The Airbnb data tables (listings, hosts, reviews, ...) come from schema.sql and load.sh,
--     not from here.
-- ============================================================================================
\set ON_ERROR_STOP on
\set QUIET on
SET client_min_messages = warning;   -- hide "already exists, skipping" notices

CREATE TABLE IF NOT EXISTS schema_migrations (
  id         text        PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);


-- --------------------------------------------------------------------------------------------
-- 0001: users, their password hashes, and the stays they bookmark
-- --------------------------------------------------------------------------------------------
BEGIN;
SELECT NOT EXISTS (SELECT 1 FROM schema_migrations WHERE id = '0001_users_credentials_bookmarks') AS pending \gset
\if :pending
\echo Applying 0001_users_credentials_bookmarks

-- One row per person with an account. Nothing secret lives here, so it is safe to
-- SELECT * and send to the page.
CREATE TABLE users (
  user_id       bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text        NOT NULL CHECK (email = btrim(email) AND email LIKE '_%@_%.__%'),
  display_name  text        NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 80),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
-- Emails are unique without regard to case: Ana@UW.edu and ana@uw.edu are the same account.
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));

-- Password hashes, in their own table so a query on users can never leak them by accident.
-- One row per user; deleting the user deletes it.
-- password_hash holds the whole encoded hash from the hashing library (for example
-- '$argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>', or '$2b$12$...' for bcrypt). That string
-- already contains the algorithm, its settings and the salt, so they need no columns of their own.
-- Never store the password itself.
CREATE TABLE user_credentials (
  user_id               bigint      PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  password_hash         text        NOT NULL CHECK (password_hash LIKE '$%'),
  password_updated_at   timestamptz NOT NULL DEFAULT now(),
  failed_login_attempts integer     NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  locked_until          timestamptz             -- set after too many failed attempts; NULL = not locked
);

-- Stays a user saved. A user can bookmark a listing once; deleting the user or the listing
-- removes the bookmark.
-- The constraint is named so load.sh can put it back after reloading the listings
-- (dropping the listings table removes it).
CREATE TABLE bookmarks (
  user_id    bigint      NOT NULL REFERENCES users ON DELETE CASCADE,
  listing_id bigint      NOT NULL,
  note       text        CHECK (length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, listing_id),
  CONSTRAINT bookmarks_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES listings ON DELETE CASCADE
);
-- For "who bookmarked this stay?" and "most bookmarked stays". The primary key already covers
-- "my bookmarks" (it starts with user_id).
CREATE INDEX bookmarks_listing_id_idx ON bookmarks (listing_id);

INSERT INTO schema_migrations (id) VALUES ('0001_users_credentials_bookmarks');
\endif
COMMIT;


-- --------------------------------------------------------------------------------------------
-- 0002: login sessions
-- --------------------------------------------------------------------------------------------
BEGIN;
SELECT NOT EXISTS (SELECT 1 FROM schema_migrations WHERE id = '0002_sessions') AS pending \gset
\if :pending
\echo Applying 0002_sessions

-- One row per signed-in browser. The browser holds a random token in an HttpOnly cookie; this
-- table stores only the SHA-256 hash of that token, so someone who reads the database still
-- can't sign in as anyone. Deleting the user signs them out everywhere.
CREATE TABLE sessions (
  token_hash   bytea       PRIMARY KEY CHECK (length(token_hash) = 32),
  user_id      bigint      NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  user_agent   text        CHECK (length(user_agent) <= 300),
  CHECK (expires_at > created_at)
);
-- For "sign out everywhere" and listing a user's sessions.
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
-- For clearing out expired sessions.
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

INSERT INTO schema_migrations (id) VALUES ('0002_sessions');
\endif
COMMIT;


-- --------------------------------------------------------------------------------------------
-- 0003: bookings, with no two confirmed stays at one listing sharing a night
-- --------------------------------------------------------------------------------------------
BEGIN;
SELECT NOT EXISTS (SELECT 1 FROM schema_migrations WHERE id = '0003_bookings') AS pending \gset
\if :pending
\echo Applying 0003_bookings

-- btree_gist lets one GiST index compare plain values with = (listing_id) next to ranges
-- with && (dates), which the no-overlap rule below needs.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- One row per booking. A stay covers the nights from check_in up to, but not including,
-- check_out: someone leaving on the 15th does not block someone arriving on the 15th.
-- Prices are copied from the listing when booked, so later price changes don't alter it.
-- Money is in the listing's local currency, like listings.price.
-- Cancelling keeps the row (status 'cancelled') and frees its nights.
-- Deleting the user deletes their bookings. Deleting a listing is refused while it has bookings.
-- The listings constraint is named so load.sh can put it back after reloading the listings.
CREATE TABLE bookings (
  booking_id      bigint        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id      bigint        NOT NULL,
  user_id         bigint        NOT NULL REFERENCES users ON DELETE CASCADE,
  check_in        date          NOT NULL,
  check_out       date          NOT NULL,
  guests          smallint      NOT NULL CHECK (guests >= 1),
  status          text          NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  nightly_price   numeric(10,2) NOT NULL CHECK (nightly_price >= 0),
  cleaning_fee    numeric(10,2) NOT NULL DEFAULT 0 CHECK (cleaning_fee >= 0),
  extra_guest_fee numeric(10,2) NOT NULL DEFAULT 0 CHECK (extra_guest_fee >= 0),  -- per extra guest, per night
  total_price     numeric(10,2) NOT NULL CHECK (total_price >= 0),
  created_at      timestamptz   NOT NULL DEFAULT now(),
  cancelled_at    timestamptz,
  CHECK (check_out > check_in),
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
  CONSTRAINT bookings_listing_id_fkey FOREIGN KEY (listing_id) REFERENCES listings,
  -- The rule: a confirmed booking can't share a night with another confirmed booking of the same
  -- listing. Postgres checks it on every INSERT and UPDATE, also when two arrive at once; the
  -- loser fails with error 23P01 (exclusion_violation). This also indexes availability lookups.
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (
    listing_id WITH =,
    daterange(check_in, check_out, '[)') WITH &&
  ) WHERE (status = 'confirmed')
);
-- For "my bookings".
CREATE INDEX bookings_user_id_idx ON bookings (user_id, check_in);

INSERT INTO schema_migrations (id) VALUES ('0003_bookings');
\endif
COMMIT;


-- --------------------------------------------------------------------------------------------
-- 0004: host accounts, and who cancelled a booking
-- --------------------------------------------------------------------------------------------
BEGIN;
SELECT NOT EXISTS (SELECT 1 FROM schema_migrations WHERE id = '0004_host_accounts') AS pending \gset
\if :pending
\echo Applying 0004_host_accounts

-- A user is a host when host_id links them to a host from the Airbnb data; their listings are
-- the listings with that host_id. NULL for everyone else. One login per host (UNIQUE).
-- Nobody can link themselves: the team links demo accounts by hand. A host is still a normal
-- user and can book other hosts' places.
-- The constraint is named so load.sh can put it back after reloading the hosts.
ALTER TABLE users ADD COLUMN host_id bigint
  CONSTRAINT users_host_id_key UNIQUE
  CONSTRAINT users_host_id_fkey REFERENCES hosts;

-- Guests and hosts can both cancel, so record which one did. Bookings cancelled before this
-- migration could only have been cancelled by their guest.
ALTER TABLE bookings ADD COLUMN cancelled_by text CHECK (cancelled_by IN ('guest', 'host'));
UPDATE bookings SET cancelled_by = 'guest' WHERE status = 'cancelled';
ALTER TABLE bookings ADD CONSTRAINT bookings_cancelled_by_check1
  CHECK ((status = 'cancelled') = (cancelled_by IS NOT NULL));

INSERT INTO schema_migrations (id) VALUES ('0004_host_accounts');
\endif
COMMIT;


-- --------------------------------------------------------------------------------------------
-- 0005: messages between a guest and a host, and nothing is ever deleted
-- --------------------------------------------------------------------------------------------
BEGIN;
SELECT NOT EXISTS (SELECT 1 FROM schema_migrations WHERE id = '0005_messages_keep_everything') AS pending \gset
\if :pending
\echo Applying 0005_messages_keep_everything

-- Rule from here on: accounts, bookings and messages are never deleted. Closing an account marks
-- it closed (deleted_at) and cancels its upcoming bookings; everything stays for the record.
--
-- A closed account can't sign in, and its email and host link are free for a new account, so
-- both are unique only among open accounts. (The new indexes keep the old names, so the API's
-- "email already used" check still recognises them.)
ALTER TABLE users ADD COLUMN deleted_at timestamptz;
DROP INDEX users_email_lower_key;
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email)) WHERE deleted_at IS NULL;
ALTER TABLE users DROP CONSTRAINT users_host_id_key;
CREATE UNIQUE INDEX users_host_id_key ON users (host_id) WHERE deleted_at IS NULL;

-- Bookings no longer go away with their user.
ALTER TABLE bookings DROP CONSTRAINT bookings_user_id_fkey,
  ADD CONSTRAINT bookings_user_id_fkey FOREIGN KEY (user_id) REFERENCES users;

-- One thread per booking, between its guest (bookings.user_id) and the host of its listing.
-- sender_role says who wrote each message; the API works it out from the session, never from
-- the browser. Messages can't be edited: only read_at changes, once, when the other side reads it.
CREATE TABLE messages (
  message_id  bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  bigint      NOT NULL REFERENCES bookings,
  sender_role text        NOT NULL CHECK (sender_role IN ('guest', 'host')),
  body        text        NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz,                       -- NULL = the other side hasn't read it yet
  CHECK (read_at IS NULL OR read_at >= created_at)
);
-- For a thread in order, and for "messages after this one".
CREATE INDEX messages_booking_id_idx ON messages (booking_id, message_id);

-- The database refuses to delete (or empty) these tables, whatever code or person asks.
CREATE FUNCTION forbid_delete() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'Rows in % are never deleted: close the account or cancel the booking instead.', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END
$fn$;
CREATE TRIGGER users_never_delete    BEFORE DELETE ON users    FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER bookings_never_delete BEFORE DELETE ON bookings FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER messages_never_delete BEFORE DELETE ON messages FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER users_never_truncate    BEFORE TRUNCATE ON users    FOR EACH STATEMENT EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER bookings_never_truncate BEFORE TRUNCATE ON bookings FOR EACH STATEMENT EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER messages_never_truncate BEFORE TRUNCATE ON messages FOR EACH STATEMENT EXECUTE FUNCTION forbid_delete();

-- Messages can't be edited; read_at can only go from NULL to a time.
CREATE FUNCTION messages_only_mark_read() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF (NEW.message_id, NEW.booking_id, NEW.sender_role, NEW.body, NEW.created_at)
     IS DISTINCT FROM (OLD.message_id, OLD.booking_id, OLD.sender_role, OLD.body, OLD.created_at)
     OR (OLD.read_at IS NOT NULL AND NEW.read_at IS DISTINCT FROM OLD.read_at) THEN
    RAISE EXCEPTION 'Messages can''t be edited; only read_at can be set, once.'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$fn$;
CREATE TRIGGER messages_only_mark_read BEFORE UPDATE ON messages
  FOR EACH ROW EXECUTE FUNCTION messages_only_mark_read();

INSERT INTO schema_migrations (id) VALUES ('0005_messages_keep_everything');
\endif
COMMIT;


-- --------------------------------------------------------------------------------------------
-- Template for the next migration: copy everything between the lines, uncomment it, and
-- change NNNN_short_name in BOTH places.
-- --------------------------------------------------------------------------------------------
-- BEGIN;
-- SELECT NOT EXISTS (SELECT 1 FROM schema_migrations WHERE id = 'NNNN_short_name') AS pending \gset
-- \if :pending
-- \echo Applying NNNN_short_name
--
-- ALTER TABLE ... ;
--
-- INSERT INTO schema_migrations (id) VALUES ('NNNN_short_name');
-- \endif
-- COMMIT;

\echo Migrations are up to date.
