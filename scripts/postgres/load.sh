#!/usr/bin/env bash
# Load the CSVs from export-csv.js into a local PostgreSQL database (default name: airbnb).
#   bash scripts/postgres/load.sh <csv folder> [database name]
# Creates the database if needed, then drops and recreates every table in schema.sql and reloads it.
# The app's own tables (users, bookmarks, ... from migrations.sql) are kept; their links to the
# reloaded listings are put back at the end. Then migrations.sql runs, so a new database gets them too.
set -euo pipefail

CSV_DIR="$(cd "${1:?Usage: load.sh <csv folder> [database name]}" && pwd)"
DB="${2:-airbnb}"
HERE="$(cd "$(dirname "$0")" && pwd)"

if ! psql -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = '$DB'" | grep -q 1; then
  createdb "$DB"
  echo "Created database $DB."
fi

psql -v ON_ERROR_STOP=1 -q -d "$DB" <<SQL
BEGIN;
\i '$HERE/schema.sql'
\copy hosts              FROM '$CSV_DIR/hosts.csv'              WITH (FORMAT csv, HEADER true)
\copy host_verifications FROM '$CSV_DIR/host_verifications.csv' WITH (FORMAT csv, HEADER true)
\copy listings           FROM '$CSV_DIR/listings.csv'           WITH (FORMAT csv, HEADER true)
\copy amenities (name)   FROM '$CSV_DIR/amenities.csv'          WITH (FORMAT csv, HEADER true)

-- listing_amenities.csv has amenity names; swap them for the new amenity_id values.
CREATE TEMP TABLE listing_amenity_names (listing_id bigint, amenity_name text);
\copy listing_amenity_names FROM '$CSV_DIR/listing_amenities.csv' WITH (FORMAT csv, HEADER true)
INSERT INTO listing_amenities (listing_id, amenity_id)
  SELECT n.listing_id, a.amenity_id FROM listing_amenity_names n JOIN amenities a ON a.name = n.amenity_name;

\copy reviewers          FROM '$CSV_DIR/reviewers.csv'          WITH (FORMAT csv, HEADER true)
\copy reviews            FROM '$CSV_DIR/reviews.csv'            WITH (FORMAT csv, HEADER true)

-- Dropping listings and hosts above also dropped the bookmarks -> listings, bookings -> listings
-- and users -> hosts constraints. Put them back (this fails, and the whole reload is undone, if a
-- bookmark or booking points at a listing that is gone, or a host account at a host that is gone).
DO \$\$
BEGIN
  IF to_regclass('public.bookmarks') IS NOT NULL THEN
    ALTER TABLE bookmarks DROP CONSTRAINT IF EXISTS bookmarks_listing_id_fkey;
    ALTER TABLE bookmarks ADD CONSTRAINT bookmarks_listing_id_fkey
      FOREIGN KEY (listing_id) REFERENCES listings ON DELETE CASCADE;
  END IF;
  IF to_regclass('public.bookings') IS NOT NULL THEN
    ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_listing_id_fkey;
    ALTER TABLE bookings ADD CONSTRAINT bookings_listing_id_fkey
      FOREIGN KEY (listing_id) REFERENCES listings;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'host_id') THEN
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_host_id_fkey;
    ALTER TABLE users ADD CONSTRAINT users_host_id_fkey FOREIGN KEY (host_id) REFERENCES hosts;
  END IF;
END
\$\$;
COMMIT;
ANALYZE;
SQL

psql -q -d "$DB" -f "$HERE/migrations.sql"

echo "Loaded into database $DB:"
psql -d "$DB" -c "
  SELECT 'hosts' AS table_name, count(*) AS rows FROM hosts
  UNION ALL SELECT 'host_verifications', count(*) FROM host_verifications
  UNION ALL SELECT 'listings', count(*) FROM listings
  UNION ALL SELECT 'amenities', count(*) FROM amenities
  UNION ALL SELECT 'listing_amenities', count(*) FROM listing_amenities
  UNION ALL SELECT 'reviewers', count(*) FROM reviewers
  UNION ALL SELECT 'reviews', count(*) FROM reviews;"
