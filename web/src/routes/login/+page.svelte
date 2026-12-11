<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Log in"
  description="email and password; afterwards, go back to the page you came from."
  routes={['POST /api/auth/login']}
/>
