<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Your account"
  description="change your name, email and password, see where you're signed in, sign out everywhere, close the account."
  routes={['GET /api/me', 'PATCH /api/me', 'POST /api/me/password', 'GET /api/me/sessions', 'POST /api/auth/logout-all', 'DELETE /api/me']}
/>
