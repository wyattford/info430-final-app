<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Conversation"
  description="the messages for one booking and a box to send a new one (works for both guest and host)."
  routes={['GET /api/bookings/:id/messages', 'POST /api/bookings/:id/messages', 'POST /api/bookings/:id/messages/read']}
/>
