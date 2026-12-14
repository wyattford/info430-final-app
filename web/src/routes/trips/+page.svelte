<!-- Your trips: GET /api/me/bookings. The server sends upcoming stays first, then past and
     cancelled ones. Each row opens /trips/<id>. -->
<script>
  import { goto } from '$app/navigation';
  import { Badge } from '@pocket-id/ui/badge';
  import { Button } from '@pocket-id/ui/button';
  import { Skeleton } from '@pocket-id/ui/skeleton';
  import * as Empty from '@pocket-id/ui/empty';
  import * as Alert from '@pocket-id/ui/alert';
  import Photo from '#lib/Photo.svelte';
  import { api } from '#lib/api.js';
  import { session } from '#lib/session.svelte.js';
  import { currencyFor } from '#lib/currency.js';
  import { money, plural, longDate } from '#lib/format.js';
  import CompassIcon from '~icons/solar/compass-linear';
  import ChatIcon from '~icons/solar/chat-round-dots-linear';

  let bookings = $state(null);   // null while loading
  let error = $state('');

  $effect(() => { if (session.user === null) goto('/login?next=/trips', { replaceState: true }); });

  $effect(() => {
    if (!session.user) return;
    api('/api/me/bookings')
      .then(data => (bookings = data.bookings))
      .catch(err => (error = err.message));
  });

  const upcoming = $derived((bookings ?? []).filter(b => b.upcoming));
  const earlier = $derived((bookings ?? []).filter(b => !b.upcoming));
  const status = b => (b.status === 'cancelled' ? 'Cancelled' : b.upcoming ? 'Confirmed' : 'Past');
</script>

<svelte:head><title>Your trips</title></svelte:head>

{#snippet row(b)}
  <!-- The Message button sits on top of the row's link (a button can't go inside a link). -->
  <div class="relative">
  <a href="/trips/{b._id}" class="border-border hover:bg-fill-selected flex gap-4 rounded-xl border p-3 pb-12 transition-colors sm:pb-3">
    <Photo src={b.listing.photo} seed={b.listing._id} label={b.listing.city} class="aspect-[4/3] w-32 shrink-0 rounded-lg sm:w-44" />
    <div class="flex min-w-0 flex-1 flex-col gap-1">
      <div class="flex items-start justify-between gap-3">
        <h3 class="text-heading line-clamp-1">{[b.listing.neighborhood, b.listing.city].filter(Boolean).join(', ')}</h3>
        <Badge>{status(b)}</Badge>
      </div>
      <p class="text-control text-fg-muted line-clamp-1">{b.listing.name}</p>
      <p class="text-body">{longDate(b.check_in)} to {longDate(b.check_out)}</p>
      <p class="text-control text-fg-muted">
        {plural(b.nights, 'night')} · {plural(b.guests, 'guest')} · {money(b.total_price, currencyFor(b.listing.country_code))} total
      </p>
    </div>
  </a>
  <Button href="/inbox/{b._id}" variant="outline" size="sm" class="absolute right-3 bottom-3"><ChatIcon /> Message</Button>
  </div>
{/snippet}

<main class="mx-auto max-w-3xl px-5 pb-16">
  <h1 class="font-display text-display-s py-8">Your trips</h1>

  {#if error}
    <Alert.Root variant="destructive"><Alert.Title>Couldn't load your trips</Alert.Title><Alert.Description>{error}</Alert.Description></Alert.Root>
  {:else if bookings === null}
    <div class="flex flex-col gap-4">
      {#each { length: 3 } as _, i (i)}<Skeleton class="h-32 w-full rounded-xl" />{/each}
    </div>
  {:else if bookings.length === 0}
    <Empty.Root>
      <Empty.Header>
        <Empty.Media variant="icon"><CompassIcon /></Empty.Media>
        <Empty.Title>No trips yet</Empty.Title>
        <Empty.Description>When you book a stay, it shows up here.</Empty.Description>
      </Empty.Header>
      <Empty.Content><Button href="/">Find a stay</Button></Empty.Content>
    </Empty.Root>
  {:else}
    {#if upcoming.length}
      <section class="mb-10 flex flex-col gap-4">
        <h2 class="text-title">Upcoming</h2>
        {#each upcoming as b (b._id)}{@render row(b)}{/each}
      </section>
    {/if}
    {#if earlier.length}
      <section class="flex flex-col gap-4">
        <h2 class="text-title">Past and cancelled</h2>
        {#each earlier as b (b._id)}{@render row(b)}{/each}
      </section>
    {/if}
  {/if}
</main>
