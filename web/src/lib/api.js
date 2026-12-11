// Every page talks to the server through this one function, for example:
//   const data = await api('/api/listings?q=Porto');
//   await api('/api/me/bookings', { method: 'POST', body: { listing_id, check_in, check_out } });
// It returns the server's JSON, or throws an Error whose message is the server's "error" text
// and whose .status is the HTTP status (401 = not signed in, 404 = not found, ...).
export async function api(path, { method = 'GET', body, fetch: doFetch = fetch } = {}) {
  const options = { method };
  // The server only accepts changes sent as JSON (see the rules at the top of API.md).
  if (method !== 'GET') {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body ?? {});
  }
  const res = await doFetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `The server answered ${res.status}.`);
    err.status = res.status;
    throw err;
  }
  return data;
}
