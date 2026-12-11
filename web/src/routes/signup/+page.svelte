<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Create an account"
  description="display name, email and password."
  routes={['POST /api/auth/register']}
/>
