<script>
  import ComingSoon from '#lib/ComingSoon.svelte';
</script>

<ComingSoon
  title="Saved places"
  description="the listings you bookmarked, each with a Remove button."
  routes={['GET /api/me/bookmarks', 'DELETE /api/me/bookmarks/:listingId']}
/>
