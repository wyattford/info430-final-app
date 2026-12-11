<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Inbox"
  description="one row per booking that has messages, newest first, with unread counts."
  routes={['GET /api/me/messages']}
/>
