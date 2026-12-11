<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Your trips"
  description="upcoming, past and cancelled bookings."
  routes={['GET /api/me/bookings']}
/>
