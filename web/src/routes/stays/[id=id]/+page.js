// Runs before the stay page shows: gets everything about one listing from GET /api/listings/:id.
import { error } from '@sveltejs/kit';
import { api } from '#lib/api.js';

export async function load({ fetch, params }) {
  try {
    const { listing } = await api(`/api/listings/${params.id}`, { fetch });
    return { listing };
  } catch (err) {
    error(err.status === 404 ? 404 : 500, err.message);
  }
}
