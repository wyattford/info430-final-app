<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Trip details"
  description="one booking: dates, price, the place, a Cancel button and a link to its messages."
  routes={['GET /api/me/bookings/:id', 'POST /api/me/bookings/:id/cancel']}
/>
