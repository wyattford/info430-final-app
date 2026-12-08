// Runs in the browser: sends the search to our server and draws one card per listing.
const form = document.getElementById('search');
const input = document.getElementById('q');
const statusEl = document.getElementById('status');
const results = document.getElementById('results');

// Prices in this dataset are in each listing's local currency.
const CURRENCY = { US: 'USD', CA: 'CAD', PT: 'EUR', ES: 'EUR', TR: 'TRY', HK: 'HKD', AU: 'AUD', BR: 'BRL' };

function formatPrice(amount, countryCode) {
  const currency = CURRENCY[countryCode];
  if (!currency) return amount.toFixed(0);
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
}

function card(l) {
  const a = document.createElement('a');
  a.className = 'card';
  a.href = l.listing_url;
  a.target = '_blank';
  a.rel = 'noopener';

  const img = document.createElement('img');
  img.src = l.photo;
  img.alt = '';
  img.loading = 'lazy';
  img.onerror = () => img.classList.add('broken');

  const body = document.createElement('div');
  body.className = 'body';

  const name = document.createElement('h2');
  name.textContent = l.name;

  const place = document.createElement('p');
  place.className = 'place';
  place.textContent = [l.neighborhood, l.city].filter(Boolean).join(', ');

  const meta = document.createElement('p');
  meta.className = 'meta';
  const price = document.createElement('strong');
  price.textContent = formatPrice(l.price, l.country_code);
  const per = document.createTextNode(' / night');
  const rating = document.createElement('span');
  rating.className = 'rating';
  rating.textContent = l.rating != null
    ? `★ ${l.rating}/100 · ${l.reviews} review${l.reviews === 1 ? '' : 's'}`
    : 'No rating yet';
  meta.append(price, per, rating);

  body.append(name, place, meta);
  a.append(img, body);
  return a;
}

async function search(q) {
  statusEl.textContent = 'Searching…';
  results.replaceChildren();
  try {
    const res = await fetch('/api/listings?q=' + encodeURIComponent(q));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    if (data.total === 0) {
      statusEl.textContent = `No listings found for "${q}".`;
      return;
    }
    const shown = data.listings.length;
    statusEl.textContent = data.total > shown
      ? `${data.total} listings match "${q}". Showing the ${shown} with the most reviews.`
      : `${data.total} listing${data.total === 1 ? '' : 's'} match "${q}".`;
    results.replaceChildren(...data.listings.map(card));
  } catch (err) {
    statusEl.textContent = 'Something went wrong: ' + err.message;
  }
}

form.addEventListener('submit', e => {
  e.preventDefault();
  const q = input.value.trim();
  if (q) search(q);
});
