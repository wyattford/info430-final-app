// Who is signed in, shared by every page. The top menu fills it in when the site opens.
//   session.user === undefined  still checking
//   session.user === null       signed out
//   session.user = { user_id, email, display_name, is_host, ... }   signed in
import { api } from './api.js';

export const session = $state({ user: undefined });

export async function loadSession() {
  try {
    session.user = (await api('/api/me')).user;
  } catch {
    session.user = null;
  }
}
