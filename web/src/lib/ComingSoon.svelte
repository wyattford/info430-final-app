<!-- A placeholder for a page that isn't built yet: what it will show and which /api routes it will use. -->
<script>
  import { page } from '$app/state';
  import * as Empty from '@pocket-id/ui/empty';
  import { Badge } from '@pocket-id/ui/badge';
  import WidgetIcon from '~icons/solar/widget-linear';

  let { title, description, routes = [] } = $props();
</script>

<svelte:head><title>{title}</title></svelte:head>

<main class="mx-auto max-w-6xl px-5">
  <Empty.Root>
    <Empty.Header>
      <Empty.Media variant="icon"><WidgetIcon /></Empty.Media>
      <Empty.Title>{title}</Empty.Title>
      <Empty.Description>Coming soon: {description}</Empty.Description>
    </Empty.Header>
    <Empty.Content>
      <div class="flex flex-wrap gap-1.5">
        {#each routes as route (route)}<Badge variant="mono">{route}</Badge>{/each}
      </div>
      {#if page.params.id}<p class="text-caption text-fg-muted">Id from the address: {page.params.id}</p>{/if}
    </Empty.Content>
  </Empty.Root>
</main>
