// Runs before the search page shows. The page's address holds the search, using the same option
// names as GET /api/listings, so /?market=Porto&amenity=Wifi&sort=rating asks the server for
// /api/listings?market=Porto&amenity=Wifi&sort=rating. That way Back, Refresh and shared links
// all show the same results.
import { api } from '#lib/api.js';

// The filter choices don't change while the site is open, so they're only fetched once.
let filtersRequest;

export async function load({ fetch, url }) {
  filtersRequest ??= api('/api/listings/filters', { fetch }).catch(err => {
    filtersRequest = null;
    throw err;
  });
  const filters = await filtersRequest;

  if (url.searchParams.size === 0) return { filters, results: null, error: null };
  try {
    return { filters, results: await api('/api/listings?' + url.searchParams, { fetch }), error: null };
  } catch (err) {
    return { filters, results: null, error: err.message };
  }
}
