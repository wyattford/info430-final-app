<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Guest booking"
  description="one booking at your listing, with a Cancel button and a link to the conversation."
  routes={['GET /api/host/bookings/:id', 'POST /api/host/bookings/:id/cancel']}
/>
