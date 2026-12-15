<!-- The host dashboard, for accounts linked to a host:
       GET /api/host/listings                      your listings, with upcoming bookings and next check-in
       GET /api/host/bookings?when=...&listing_id= bookings at your listings (100 at a time)
     Click a listing to see only its bookings. Each booking opens /host/bookings/<id>. -->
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
  import ChatIcon from '~icons/solar/chat-round-dots-linear';
  import CalendarIcon from '~icons/solar/calendar-linear';

  let listings = $state(null);   // null while loading
  let bookings = $state(null);   // { total, bookings } for the chosen tab and listing
  let error = $state('');
  let when = $state('upcoming'); // 'upcoming' or 'past' (past includes cancelled)
  let listingId = $state('');    // '' = all listings

  // Signed out: log in. Signed in but not a host: back to the home page.
  $effect(() => {
    if (session.user === null) goto('/login?next=/host', { replaceState: true });
    else if (session.user && !session.user.is_host) goto('/', { replaceState: true });
  });

  $effect(() => {
    if (!session.user?.is_host) return;
    api('/api/host/listings')
      .then(data => (listings = data.listings))
      .catch(err => (error = err.message));
  });

  // Reload the bookings whenever the tab or the chosen listing changes.
  $effect(() => {
    if (!session.user?.is_host) return;
    const params = new URLSearchParams({ limit: '100' });
    if (when === 'upcoming') params.set('when', 'upcoming');
    if (listingId) params.set('listing_id', listingId);
    bookings = null;
    api(`/api/host/bookings?${params}`)
      .then(data => {
        // "Past and cancelled" = everything that isn't upcoming.
        if (when === 'past') data.bookings = data.bookings.filter(b => !b.upcoming);
        bookings = data;
      })
      .catch(err => (error = err.message));
  });

  const place = l => [l.neighborhood, l.city].filter(Boolean).join(', ');
  const chosen = $derived(listings?.find(l => l._id === listingId));
  const status = b => (b.status === 'cancelled' ? 'Cancelled' : b.upcoming ? 'Confirmed' : 'Past');
</script>

<svelte:head><title>Hosting</title></svelte:head>

<main class="mx-auto max-w-6xl px-5 pb-16">
  <h1 class="font-display text-display-s py-8">Hosting</h1>

  {#if error}
    <Alert.Root variant="destructive" class="mb-6"><Alert.Title>Something went wrong</Alert.Title><Alert.Description>{error}</Alert.Description></Alert.Root>
  {/if}

  <!-- Your listings. Click one to filter the bookings below. -->
  <section class="mb-10">
    <h2 class="text-title mb-4">Your listings {listings ? `(${listings.length})` : ''}</h2>
    {#if listings === null}
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {#each { length: 3 } as _, i (i)}<Skeleton class="h-28 rounded-xl" />{/each}
      </div>
    {:else}
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {#each listings as l (l._id)}
          <button
            type="button"
            onclick={() => (listingId = listingId === l._id ? '' : l._id)}
            class="border-border hover:bg-fill-selected flex gap-3 rounded-xl border p-3 text-start transition-colors
                   {listingId === l._id ? 'bg-fill-selected outline-primary outline-2' : ''}"
          >
            <Photo src={l.photo} seed={l._id} class="size-20 shrink-0 rounded-lg" />
            <div class="flex min-w-0 flex-col gap-0.5">
              <p class="text-heading line-clamp-1">{l.name}</p>
              <p class="text-caption text-fg-muted line-clamp-1">{place(l)} · {money(l.price, l.currency)} a night</p>
              <p class="text-caption text-fg-muted">
                {l.upcoming_bookings ? plural(l.upcoming_bookings, 'upcoming booking') : 'No upcoming bookings'}
              </p>
              {#if l.next_check_in}<p class="text-caption">Next check-in {longDate(l.next_check_in)}</p>{/if}
            </div>
          </button>
        {/each}
      </div>
    {/if}
  </section>

  <!-- Bookings at your listings. -->
  <section>
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <h2 class="text-title me-2">Bookings</h2>
      <Button size="sm" variant={when === 'upcoming' ? 'default' : 'ghost'} onclick={() => (when = 'upcoming')}>Upcoming</Button>
      <Button size="sm" variant={when === 'past' ? 'default' : 'ghost'} onclick={() => (when = 'past')}>Past and cancelled</Button>
      {#if chosen}
        <Badge variant="outline" class="ms-2">Only: {chosen.name}</Badge>
        <Button size="sm" variant="ghost" onclick={() => (listingId = '')}>Show all listings</Button>
      {/if}
    </div>

    {#if bookings === null}
      <div class="flex flex-col gap-3">
        {#each { length: 3 } as _, i (i)}<Skeleton class="h-20 rounded-xl" />{/each}
      </div>
    {:else if bookings.bookings.length === 0}
      <Empty.Root>
        <Empty.Header>
          <Empty.Media variant="icon"><CalendarIcon /></Empty.Media>
          <Empty.Title>{when === 'upcoming' ? 'No upcoming bookings' : 'No past or cancelled bookings'}</Empty.Title>
          <Empty.Description>Bookings guests make at your listings show up here.</Empty.Description>
        </Empty.Header>
      </Empty.Root>
    {:else}
      <div class="flex flex-col gap-3">
        {#each bookings.bookings as b (b._id)}
          <!-- The Message button sits on top of the row's link (a button can't go inside a link). -->
          <div class="relative">
            <a href="/host/bookings/{b._id}" class="border-border hover:bg-fill-selected flex items-center gap-4 rounded-xl border p-3 pe-36 transition-colors">
              <Photo src={b.listing.photo} seed={b.listing._id} class="size-14 shrink-0 rounded-lg" />
              <div class="min-w-0 flex-1">
                <p class="text-heading line-clamp-1">{b.guest.display_name} · {plural(b.guests, 'guest')}</p>
                <p class="text-caption text-fg-muted line-clamp-1">{b.listing.name}</p>
                <p class="text-caption">
                  {longDate(b.check_in)} to {longDate(b.check_out)} · {plural(b.nights, 'night')} · {money(b.total_price, currencyFor(b.listing.country_code))}
                </p>
              </div>
              <Badge>{status(b)}</Badge>
            </a>
            <Button href="/inbox/{b._id}" variant="outline" size="sm" class="absolute end-3 top-1/2 -translate-y-1/2"><ChatIcon /> Message</Button>
          </div>
        {/each}
      </div>
    {/if}
  </section>
</main>
