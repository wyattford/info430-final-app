<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Host dashboard"
  description="your listings and the bookings guests have made at them (host accounts only)."
  routes={['GET /api/host/listings', 'GET /api/host/bookings']}
/>
