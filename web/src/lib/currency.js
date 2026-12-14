// Bookings and bookmarks come back with a country code but no currency, so work it out here.
// This is the same table the server uses in routes/listings.js (CURRENCY_SQL).
const BY_COUNTRY = { US: 'USD', AU: 'AUD', BR: 'BRL', CA: 'CAD', HK: 'HKD', CN: 'HKD', ES: 'EUR', PT: 'EUR', TR: 'TRY' };

// currencyFor('AU') -> 'AUD'. Unknown codes give null, and money() then shows a plain number.
export const currencyFor = code => BY_COUNTRY[code] ?? null;
