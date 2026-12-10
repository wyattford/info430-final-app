// Listing endpoints, no sign-in needed:
//
//   GET /api/listings            search with filters, sorting and pages
//   GET /api/listings/filters    every option the search filters accept, for building the controls
//   GET /api/listings/:id        everything about one listing
//
// (GET /api/listings/:id/availability lives in routes/bookings.js.)
//
// Every value from the browser goes into the SQL as a $1, $2, ... parameter. The search builds
// its WHERE clause from fixed pieces of SQL text; only their parameters come from the user.
const express = require('express');
const { pool } = require('../db');

const router = express.Router();
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
class InputError extends Error {}

// Prices are in each listing's local currency, and the data has no currency column, so it is
// worked out from the country. The 19 listings marked China are all in the Hong Kong market and
// priced like Hong Kong's, so they count as HKD.
const CURRENCY_SQL = `CASE l.country_code
  WHEN 'US' THEN 'USD' WHEN 'AU' THEN 'AUD' WHEN 'BR' THEN 'BRL' WHEN 'CA' THEN 'CAD'
  WHEN 'HK' THEN 'HKD' WHEN 'CN' THEN 'HKD' WHEN 'ES' THEN 'EUR' WHEN 'PT' THEN 'EUR'
  WHEN 'TR' THEN 'TRY' END`;

const SORTS = {
  reviews:    'l.number_of_reviews DESC, l.listing_id',                                     // default
  price_asc:  'l.price ASC, l.listing_id',
  price_desc: 'l.price DESC, l.listing_id',
  rating:     'l.review_scores_rating DESC NULLS LAST, l.number_of_reviews DESC, l.listing_id'
};
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 100;
const MAX_DAYS_AHEAD = 730;   // same as booking: check-in at most 2 years from today

const SEARCH_PARAMS = ['q', 'market', 'country', 'room_type', 'property_type', 'amenity',
  'min_accommodates', 'min_beds', 'min_price', 'max_price', 'superhost',
  'check_in', 'check_out', 'sort', 'page', 'limit'];

// ---------- reading the query string ----------

// ?room_type=A&room_type=B -> ['A', 'B'];  ?room_type=A -> ['A'];  missing -> [].
function list(query, name, max = 30) {
  const raw = query[name];
  if (raw === undefined) return [];
  const values = Array.isArray(raw) ? raw : [raw];
  if (!values.every(v => typeof v === 'string' && v.length <= 100)) throw new InputError(`${name} must be text.`);
  const unique = [...new Set(values.map(v => v.trim()).filter(Boolean))];
  if (unique.length > max) throw new InputError(`Pick at most ${max} values for ${name}.`);
  return unique;
}
// One text value, or null.
function one(query, name) {
  const v = query[name];
  if (v === undefined || v === '') return null;
  if (typeof v !== 'string' || v.length > 100) throw new InputError(`${name} must be one value.`);
  return v.trim();
}
// A whole number in [min, max], or null.
function wholeNumber(query, name, min, max) {
  const v = one(query, name);
  if (v === null) return null;
  if (!/^\d{1,6}$/.test(v) || Number(v) < min || Number(v) > max) {
    throw new InputError(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return Number(v);
}
// A price like 120 or 99.50, or null.
function money(query, name) {
  const v = one(query, name);
  if (v === null) return null;
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(v)) throw new InputError(`${name} must be a number like 120 or 99.50.`);
  return v;
}
// "2027-01-10" if it is a real date, or null.
function date(query, name) {
  const v = one(query, name);
  if (v === null) return null;
  const d = new Date(v + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(d) || d.toISOString().slice(0, 10) !== v) {
    throw new InputError(`${name} must be a date like 2027-01-31.`);
  }
  return v;
}
// Turn user text into a LIKE pattern that means "contains this text".
// Escaping stops % and _ in the search from acting as wildcards.
const containsPattern = text => '%' + text.replace(/[\\%_]/g, '\\$&') + '%';

// ---------- GET /api/listings ----------

router.get('/listings', wrap(async (req, res) => {
  const query = req.query;
  const unknown = Object.keys(query).filter(k => !SEARCH_PARAMS.includes(k));
  if (unknown.length) throw new InputError(`Unknown search option: ${unknown.join(', ')}.`);

  const q = (one(query, 'q') || '').slice(0, 100);
  const market = one(query, 'market');
  const country = one(query, 'country');
  const roomTypes = list(query, 'room_type');
  const propertyTypes = list(query, 'property_type');
  const amenities = list(query, 'amenity');
  const minAccommodates = wholeNumber(query, 'min_accommodates', 1, 100);
  const minBeds = wholeNumber(query, 'min_beds', 0, 100);
  const minPrice = money(query, 'min_price');
  const maxPrice = money(query, 'max_price');
  const superhost = one(query, 'superhost');
  const checkIn = date(query, 'check_in');
  const checkOut = date(query, 'check_out');
  const sort = one(query, 'sort') || 'reviews';
  const page = wholeNumber(query, 'page', 1, 100000) || 1;
  const limit = wholeNumber(query, 'limit', 1, MAX_LIMIT) || DEFAULT_LIMIT;

  if (!SORTS[sort]) throw new InputError(`sort must be one of: ${Object.keys(SORTS).join(', ')}.`);
  if (superhost !== null && superhost !== 'true' && superhost !== 'false') {
    throw new InputError('superhost must be true or false.');
  }
  if (minPrice !== null && maxPrice !== null && Number(minPrice) > Number(maxPrice)) {
    throw new InputError('min_price must not be more than max_price.');
  }
  if ((checkIn === null) !== (checkOut === null)) throw new InputError('Send both check_in and check_out, or neither.');
  if (checkIn && checkOut <= checkIn) throw new InputError('check_out must be after check_in.');

  // Prices only compare within one currency, so a price filter needs a country or a market.
  if ((minPrice !== null || maxPrice !== null) && !country && !market) {
    throw new InputError('Prices are in each country\'s own currency. Pick a country or market to filter by price.');
  }

  const where = [];
  const params = [];
  const add = value => { params.push(value); return '$' + params.length; };

  if (q) {
    const p = add(containsPattern(q));
    where.push(`(l.market ILIKE ${p} OR l.suburb ILIKE ${p} OR l.government_area ILIKE ${p} OR l.country ILIKE ${p})`);
  }
  if (market) where.push(`l.market = ${add(market)}`);
  if (country) where.push(`l.country = ${add(country)}`);
  if (roomTypes.length) where.push(`l.room_type = ANY(${add(roomTypes)}::text[])`);
  if (propertyTypes.length) where.push(`l.property_type = ANY(${add(propertyTypes)}::text[])`);
  if (amenities.length) {
    // Must have ALL the chosen amenities: count how many of them each listing has.
    const p = add(amenities);
    where.push(`l.listing_id IN (
      SELECT la.listing_id FROM listing_amenities la JOIN amenities a USING (amenity_id)
      WHERE a.name = ANY(${p}::text[])
      GROUP BY la.listing_id
      HAVING count(*) = cardinality(${p}::text[]))`);
  }
  if (minAccommodates !== null) where.push(`l.accommodates >= ${add(minAccommodates)}`);
  if (minBeds !== null) where.push(`l.beds >= ${add(minBeds)}`);
  if (minPrice !== null) where.push(`l.price >= ${add(minPrice)}::numeric`);
  if (maxPrice !== null) where.push(`l.price <= ${add(maxPrice)}::numeric`);
  if (superhost !== null) where.push(`h.host_is_superhost = ${add(superhost === 'true')}`);
  if (checkIn) {
    const { rows: [today] } = await pool.query(
      `SELECT CURRENT_DATE::text AS today, (CURRENT_DATE + ${MAX_DAYS_AHEAD})::text AS latest`);
    if (checkIn < today.today) throw new InputError("check_in can't be in the past.");
    if (checkIn > today.latest) throw new InputError('check_in can be at most 2 years from today.');
    const ci = add(checkIn), co = add(checkOut);
    // The stay must fit the listing's night limits, and no confirmed booking may share a night.
    where.push(`(${co}::date - ${ci}::date) BETWEEN l.minimum_nights AND l.maximum_nights`);
    where.push(`NOT EXISTS (
      SELECT 1 FROM bookings b
      WHERE b.listing_id = l.listing_id AND b.status = 'confirmed'
        AND daterange(b.check_in, b.check_out, '[)') && daterange(${ci}::date, ${co}::date, '[)'))`);
  }

  // A price filter on a market that mixes currencies (like "Other (International)") is refused.
  if ((minPrice !== null || maxPrice !== null) && !country) {
    const { rows: [m] } = await pool.query(
      `SELECT count(DISTINCT ${CURRENCY_SQL})::int AS currencies FROM listings l WHERE l.market = $1`, [market]);
    if (m.currencies > 1) {
      throw new InputError('That market has prices in more than one currency. Pick a country to filter by price.');
    }
  }

  const from = `FROM listings l JOIN hosts h USING (host_id) ${where.length ? 'WHERE ' + where.join('\n  AND ') : ''}`;
  const offset = (page - 1) * limit;
  const countParams = [...params];   // copied before LIMIT and OFFSET add theirs below

  const [count, rows] = await Promise.all([
    pool.query(`SELECT count(*)::int AS total ${from}`, countParams),
    pool.query(`
      SELECT l.listing_id::text                    AS "_id",
             l.name,
             l.listing_url,
             l.room_type,
             l.property_type,
             l.picture_url                         AS photo,
             l.price::float8                       AS price,   -- numeric comes back as text unless converted
             ${CURRENCY_SQL}                       AS currency,
             l.accommodates,
             l.bedrooms,
             l.beds,
             l.review_scores_rating                AS rating,  -- 0-100, NULL on listings with no scores
             l.number_of_reviews                   AS reviews,
             h.host_is_superhost                   AS superhost,
             l.market                              AS city,
             COALESCE(l.suburb, l.government_area) AS neighborhood,
             l.country,
             l.country_code
      ${from}
      ORDER BY ${SORTS[sort]}
      LIMIT ${add(limit)} OFFSET ${add(offset)}`, params)
  ]);
  const total = count.rows[0].total;
  res.json({
    query: q,
    total,
    page,
    limit,
    pages: Math.ceil(total / limit),
    sort,
    listings: rows.rows
  });
}));

// ---------- GET /api/listings/filters ----------
// Every value the search filters accept, with how many listings have each, so the page can build
// its controls without hard-coding anything. The listings only change when load.sh reloads them.
router.get('/listings/filters', wrap(async (req, res) => {
  const [amenities, roomTypes, propertyTypes, countries, markets, ranges] = await Promise.all([
    pool.query(`
      SELECT a.name, count(*)::int AS count
      FROM listing_amenities la JOIN amenities a USING (amenity_id)
      GROUP BY a.name ORDER BY count DESC, a.name`),
    pool.query(`SELECT room_type AS name, count(*)::int AS count FROM listings GROUP BY 1 ORDER BY 2 DESC, 1`),
    pool.query(`SELECT property_type AS name, count(*)::int AS count FROM listings GROUP BY 1 ORDER BY 2 DESC, 1`),
    pool.query(`
      SELECT l.country AS name, l.country_code, ${CURRENCY_SQL} AS currency, count(*)::int AS count,
             min(l.price)::float8 AS min_price, max(l.price)::float8 AS max_price
      FROM listings l GROUP BY 1, 2, 3 ORDER BY 1`),
    // A market's currency is null (and it has no price range) when it mixes currencies.
    pool.query(`
      SELECT l.market AS name, count(*)::int AS count,
             array_agg(DISTINCT l.country ORDER BY l.country) AS countries,
             CASE WHEN count(DISTINCT ${CURRENCY_SQL}) = 1 THEN min(${CURRENCY_SQL}) END AS currency,
             CASE WHEN count(DISTINCT ${CURRENCY_SQL}) = 1 THEN min(l.price)::float8 END AS min_price,
             CASE WHEN count(DISTINCT ${CURRENCY_SQL}) = 1 THEN max(l.price)::float8 END AS max_price
      FROM listings l WHERE l.market IS NOT NULL
      GROUP BY 1 ORDER BY 1`),
    pool.query(`SELECT max(accommodates)::int AS max_accommodates, max(beds)::int AS max_beds FROM listings`)
  ]);
  res.json({
    amenities: amenities.rows,
    room_types: roomTypes.rows,
    property_types: propertyTypes.rows,
    countries: countries.rows,
    markets: markets.rows,
    max_accommodates: ranges.rows[0].max_accommodates,
    max_beds: ranges.rows[0].max_beds,
    superhost: [true, false],
    sorts: Object.keys(SORTS),
    default_sort: 'reviews',
    default_limit: DEFAULT_LIMIT,
    max_limit: MAX_LIMIT
  });
}));

// ---------- GET /api/listings/:id ----------
// Everything the stay page needs about one listing: its details, its host, its amenities, its
// 10 newest reviews, and (only if you are signed in) whether you have bookmarked it and whether
// it is your own listing (so the page can hide the Book button).
// 400 if the id isn't a number, 404 if there is no such listing.
router.get('/listings/:id', wrap(async (req, res) => {
  const id = req.params.id;
  if (!/^\d{1,18}$/.test(id)) return res.status(400).json({ error: 'Listing id must be a number.' });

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
             ${CURRENCY_SQL}                       AS currency,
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
      bookmarked: bookmark ? bookmark.rowCount > 0 : null,
      is_yours: req.user ? req.user.host_id === listing.rows[0].host.host_id : null
    }
  });
}));

// Turn bad input into a 400 with its message; let anything else reach the main error handler.
router.use((err, req, res, next) => {
  if (err instanceof InputError) return res.status(400).json({ error: err.message });
  next(err);
});

module.exports = router;
// Shared with routes/host.js.
module.exports.CURRENCY_SQL = CURRENCY_SQL;
