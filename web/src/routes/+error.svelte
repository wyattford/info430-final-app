<!-- Shown when a page doesn't exist (404) or couldn't load. -->
<script>
  import { page } from '$app/state';
  import { Button } from '@pocket-id/ui/button';
  import * as Empty from '@pocket-id/ui/empty';
  import CompassIcon from '~icons/solar/compass-linear';
</script>

<svelte:head><title>{page.status === 404 ? 'Page not found' : 'Something went wrong'}</title></svelte:head>

<main class="mx-auto max-w-6xl px-5">
  <Empty.Root>
    <Empty.Header>
      <Empty.Media variant="icon"><CompassIcon /></Empty.Media>
      <Empty.Title>{page.status === 404 ? 'Page not found' : 'Something went wrong'}</Empty.Title>
      <Empty.Description>
        {page.status === 404 ? 'Nothing lives at this address.' : page.error?.message}
      </Empty.Description>
    </Empty.Header>
    <Empty.Content><Button href="/">Search for a stay</Button></Empty.Content>
  </Empty.Root>
</main>
