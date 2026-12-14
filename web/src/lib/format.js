// Small helpers for showing numbers and dates the same way on every page.

// money(25, 'EUR') -> "€25". Prices are in each listing's own currency.
export function money(amount, currency) {
  if (amount == null) return '';
  if (!currency) return String(Math.round(amount));
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
}

// plural(3, 'bed') -> "3 beds", plural(1, 'bed') -> "1 bed"
export function plural(n, word, many = word + 's') {
  return `${n} ${n === 1 ? word : many}`;
}

// longDate('2027-01-10') -> "Sun, Jan 10, 2027". Dates without a time are read as local days.
export function longDate(value) {
  if (!value) return '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + 'T00:00') : new Date(value);
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

// when('2026-12-10T19:24:02Z') -> "7:24 PM" if that is today, otherwise "Dec 10" (or "Dec 10, 2025").
export function when(value) {
  if (!value) return '';
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

// monthYear('2019-02-25T08:00:00.000Z') -> "February 2019"
export function monthYear(value) {
  return value ? new Date(value).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : '';
}
