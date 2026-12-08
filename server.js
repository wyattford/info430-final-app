// The server: serves the page in public/ and answers /api/... requests by querying MongoDB.
// The browser never talks to the database directly.
require('dotenv').config();
const express = require('express');
const { MongoClient } = require('mongodb');

const app = express();
app.use(express.json());
app.use(express.static('public'));

const client = new MongoClient(process.env.MONGODB_URI);
let listings; // the sample_airbnb.listingsAndReviews collection, set once we connect

// Turn user text into a safe, case-insensitive "contains" pattern.
// Escaping stops characters like . * ( from being treated as regex commands.
function containsPattern(text) {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(escaped, 'i');
}

// GET /api/listings?q=Porto
// Finds listings whose city (market), neighborhood (suburb or government_area) or country
// contains the search text. Returns the 24 most-reviewed matches.
app.get('/api/listings', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.json({ query: q, total: 0, listings: [] });

  const pattern = containsPattern(q);
  const filter = {
    $or: [
      { 'address.market': pattern },
      { 'address.suburb': pattern },
      { 'address.government_area': pattern },
      { 'address.country': pattern }
    ]
  };

  try {
    const [total, docs] = await Promise.all([
      listings.countDocuments(filter),
      listings.aggregate([
        { $match: filter },
        { $sort: { number_of_reviews: -1, _id: 1 } },
        { $limit: 24 },
        {
          $project: {
            name: 1,
            listing_url: 1,
            room_type: 1,
            photo: '$images.picture_url',
            // price is stored as Decimal128; convert it to a normal number for the page
            price: { $toDouble: '$price' },
            rating: '$review_scores.review_scores_rating', // 0-100, missing on new listings
            reviews: '$number_of_reviews',
            city: '$address.market',
            // use suburb when it has text, otherwise government_area (always filled in)
            neighborhood: {
              $cond: [
                { $gt: [{ $strLenCP: { $ifNull: ['$address.suburb', ''] } }, 0] },
                '$address.suburb',
                '$address.government_area'
              ]
            },
            country_code: '$address.country_code'
          }
        }
      ]).toArray()
    ]);
    res.json({ query: q, total, listings: docs });
  } catch (err) {
    console.error('Search failed:', err.message);
    res.status(500).json({ error: 'Search failed. Check the server terminal for details.' });
  }
});

const PORT = process.env.PORT || 3000;

client.connect().then(() => {
  listings = client.db(process.env.MONGODB_DB).collection('listingsAndReviews');
  app.listen(PORT, () => {
    const link = process.env.CODESPACE_NAME
      ? `https://${process.env.CODESPACE_NAME}-${PORT}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
      : `http://localhost:${PORT}`;
    console.log(`App is running. Open it here: ${link}`);
  });
}).catch(err => {
  console.error('Could not connect to MongoDB:', err.message);
  process.exit(1);
});
