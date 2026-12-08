// Export sample_airbnb.listingsAndReviews from MongoDB to one CSV file per table in scripts/postgres/schema.sql.
// Run where .env has MONGODB_URI (for example the codespace):
//   node scripts/postgres/export-csv.js <output folder>
// It stops with an error if the data breaks an assumption the schema makes (numeric ids,
// one set of details per host, every review belonging to its listing), instead of loading bad rows.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const outDir = process.argv[2];
if (!outDir) {
  console.error('Usage: node scripts/postgres/export-csv.js <output folder>');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

// ---- CSV helpers (PostgreSQL COPY ... CSV format: an unquoted empty field means NULL) ----
function cell(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) v = v.toISOString().slice(0, 10); // dates only; the times are all scrape times
  else if (v && v._bsontype === 'Decimal128') v = v.toString();
  else if (typeof v === 'boolean') v = v ? 't' : 'f';
  return '"' + String(v).replace(/"/g, '""') + '"';
}
function writer(name, columns) {
  const stream = fs.createWriteStream(path.join(outDir, name + '.csv'));
  stream.write(columns.join(',') + '\n');
  let rows = 0;
  return {
    name,
    row(values) { stream.write(values.map(cell).join(',') + '\n'); rows++; },
    close() { return new Promise(r => stream.end(r)).then(() => rows); }
  };
}

const text = v => (typeof v === 'string' && v.trim() !== '' ? v : null); // '' in Mongo becomes NULL
function id(v, what) {
  if (typeof v !== 'string' || !/^\d+$/.test(v)) throw new Error(`${what} is not a numeric id: ${JSON.stringify(v)}`);
  return v;
}
function int(v, what) {
  const s = String(v).trim();
  if (!/^\d+$/.test(s) || Number(s) > 2147483647) throw new Error(`${what} is not a whole number: ${JSON.stringify(v)}`);
  return s;
}

(async () => {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const col = client.db(process.env.MONGODB_DB).collection('listingsAndReviews');

  const hostCols = ['host_id', 'host_name', 'host_url', 'host_location', 'host_about', 'host_neighbourhood',
    'host_response_time', 'host_response_rate', 'host_is_superhost', 'host_has_profile_pic',
    'host_identity_verified', 'host_listings_count', 'host_total_listings_count',
    'host_thumbnail_url', 'host_picture_url'];
  const listingCols = ['listing_id', 'host_id', 'listing_url', 'name', 'summary', 'space', 'description',
    'neighborhood_overview', 'notes', 'transit', 'access', 'interaction', 'house_rules', 'property_type',
    'room_type', 'bed_type', 'cancellation_policy', 'accommodates', 'bedrooms', 'beds', 'bathrooms',
    'minimum_nights', 'maximum_nights', 'price', 'weekly_price', 'monthly_price', 'security_deposit',
    'cleaning_fee', 'extra_people', 'guests_included', 'picture_url', 'street', 'suburb', 'government_area',
    'market', 'country', 'country_code', 'longitude', 'latitude', 'is_location_exact', 'availability_30',
    'availability_60', 'availability_90', 'availability_365', 'number_of_reviews', 'reviews_per_month',
    'review_scores_rating', 'review_scores_accuracy', 'review_scores_cleanliness', 'review_scores_checkin',
    'review_scores_communication', 'review_scores_location', 'review_scores_value', 'first_review',
    'last_review', 'last_scraped', 'calendar_last_scraped'];

  const listingsOut = writer('listings', listingCols);
  const listingAmenitiesOut = writer('listing_amenities', ['listing_id', 'amenity_name']);
  const reviewsOut = writer('reviews', ['review_id', 'listing_id', 'reviewer_id', 'review_date', 'comments']);

  const hosts = new Map();        // host_id -> { row, scraped }
  const hostDetailDiffs = new Set();
  const verifications = new Set(); // "host_id\tverification"
  const amenityNames = new Set();
  const reviewers = new Map();    // reviewer_id -> { name, date }
  const reviewIds = new Set();

  for await (const d of col.find({}).sort({ _id: 1 })) {
    const listingId = id(d._id, 'listing _id');
    const h = d.host;
    const hostId = id(h.host_id, `host_id of listing ${listingId}`);

    // Hosts with several listings appear once per listing. Keep the copy from the most recent scrape,
    // and note hosts whose name or URL differ between copies (counts can differ between scrapes).
    const hostRow = hostCols.map(c => c === 'host_id' ? hostId
      : ['host_is_superhost', 'host_has_profile_pic', 'host_identity_verified',
         'host_response_rate', 'host_listings_count', 'host_total_listings_count'].includes(c) ? h[c] ?? null
      : text(h[c]));
    const prev = hosts.get(hostId);
    if (prev && (prev.row[1] !== hostRow[1] || prev.row[2] !== hostRow[2])) hostDetailDiffs.add(hostId);
    if (!prev || d.last_scraped > prev.scraped) hosts.set(hostId, { row: hostRow, scraped: d.last_scraped });
    for (const v of h.host_verifications || []) if (text(v)) verifications.add(hostId + '\t' + v);

    const a = d.address, rs = d.review_scores || {}, av = d.availability;
    const [longitude, latitude] = a.location.coordinates;
    listingsOut.row([
      listingId, hostId, d.listing_url, d.name, text(d.summary), text(d.space), text(d.description),
      text(d.neighborhood_overview), text(d.notes), text(d.transit), text(d.access), text(d.interaction),
      text(d.house_rules), d.property_type, d.room_type, d.bed_type, d.cancellation_policy, d.accommodates,
      d.bedrooms, d.beds, d.bathrooms,
      int(d.minimum_nights, `minimum_nights of ${listingId}`), int(d.maximum_nights, `maximum_nights of ${listingId}`),
      d.price, d.weekly_price, d.monthly_price, d.security_deposit, d.cleaning_fee, d.extra_people,
      d.guests_included, text(d.images && d.images.picture_url),
      text(a.street), text(a.suburb), text(a.government_area), text(a.market), a.country, a.country_code,
      longitude, latitude, a.location.is_location_exact,
      av.availability_30, av.availability_60, av.availability_90, av.availability_365,
      d.number_of_reviews, d.reviews_per_month,
      rs.review_scores_rating, rs.review_scores_accuracy, rs.review_scores_cleanliness, rs.review_scores_checkin,
      rs.review_scores_communication, rs.review_scores_location, rs.review_scores_value,
      d.first_review, d.last_review, d.last_scraped, d.calendar_last_scraped
    ]);

    for (const name of new Set(d.amenities || [])) {
      if (!text(name)) continue;
      amenityNames.add(name);
      listingAmenitiesOut.row([listingId, name]);
    }

    for (const r of d.reviews || []) {
      const reviewId = id(r._id, `review _id in listing ${listingId}`);
      if (r.listing_id !== d._id) throw new Error(`review ${reviewId} says listing ${r.listing_id} but sits in ${listingId}`);
      if (reviewIds.has(reviewId)) throw new Error(`review ${reviewId} appears twice`);
      reviewIds.add(reviewId);
      const reviewerId = id(r.reviewer_id, `reviewer_id of review ${reviewId}`);
      const seen = reviewers.get(reviewerId);
      if (!seen || r.date > seen.date) reviewers.set(reviewerId, { name: text(r.reviewer_name), date: r.date });
      reviewsOut.row([reviewId, listingId, reviewerId, r.date, text(r.comments)]);
    }
  }
  await client.close();

  const hostsOut = writer('hosts', hostCols);
  for (const { row } of hosts.values()) hostsOut.row(row);
  const verOut = writer('host_verifications', ['host_id', 'verification']);
  for (const k of verifications) verOut.row(k.split('\t'));
  const amenOut = writer('amenities', ['name']);
  for (const n of [...amenityNames].sort()) amenOut.row([n]);
  const reviewersOut = writer('reviewers', ['reviewer_id', 'reviewer_name']);
  for (const [rid, { name }] of reviewers) reviewersOut.row([rid, name]);

  const counts = {};
  for (const w of [hostsOut, verOut, listingsOut, amenOut, listingAmenitiesOut, reviewersOut, reviewsOut]) {
    counts[w.name] = await w.close();
  }
  console.log('Rows written:', JSON.stringify(counts));
  console.log(`Hosts whose name or URL differs between their listings: ${hostDetailDiffs.size} (kept the most recent copy)`);
})().catch(e => { console.error('Export failed:', e.message); process.exit(1); });
