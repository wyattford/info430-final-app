<!-- Saved places: GET /api/me/bookmarks, and Remove: DELETE /api/me/bookmarks/:listingId.
     (Saving happens with the heart on a stay page.) -->
<script>
  import { goto } from '$app/navigation';
  import { Button } from '@pocket-id/ui/button';
  import { Skeleton } from '@pocket-id/ui/skeleton';
  import * as Empty from '@pocket-id/ui/empty';
  import * as Alert from '@pocket-id/ui/alert';
  import { toast } from 'svelte-sonner';
  import Photo from '#lib/Photo.svelte';
  import { api } from '#lib/api.js';
  import { session } from '#lib/session.svelte.js';
  import { currencyFor } from '#lib/currency.js';
  import { money, plural } from '#lib/format.js';
  import HeartIcon from '~icons/solar/heart-linear';
  import StarIcon from '~icons/solar/star-bold';

  let saved = $state(null);   // null while loading
  let error = $state('');

  $effect(() => { if (session.user === null) goto('/login?next=/saved', { replaceState: true }); });

  $effect(() => {
    if (!session.user) return;
    api('/api/me/bookmarks')
      .then(data => (saved = data.bookmarks))
      .catch(err => (error = err.message));
  });

  async function remove(listing) {
    const before = saved;
    saved = saved.filter(s => s._id !== listing._id);   // disappears right away
    try {
      await api(`/api/me/bookmarks/${listing._id}`, { method: 'DELETE' });
      toast.success('Removed from your saved places');
    } catch (err) {
      saved = before;                                    // it didn't work: put it back
      toast.error(err.message);
    }
  }
</script>

<svelte:head><title>Saved places</title></svelte:head>

<main class="mx-auto max-w-6xl px-5 pb-16">
  <h1 class="font-display text-display-s py-8">Saved places</h1>

  {#if error}
    <Alert.Root variant="destructive"><Alert.Title>Couldn't load your saved places</Alert.Title><Alert.Description>{error}</Alert.Description></Alert.Root>
  {:else if saved === null}
    <div class="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      {#each { length: 3 } as _, i (i)}
        <div class="flex flex-col gap-2"><Skeleton class="aspect-[4/3] rounded-lg" /><Skeleton class="h-4 w-2/3" /><Skeleton class="h-4 w-1/2" /></div>
      {/each}
    </div>
  {:else if saved.length === 0}
    <Empty.Root>
      <Empty.Header>
        <Empty.Media variant="icon"><HeartIcon /></Empty.Media>
        <Empty.Title>Nothing saved yet</Empty.Title>
        <Empty.Description>Tap Save on a stay and it shows up here.</Empty.Description>
      </Empty.Header>
      <Empty.Content><Button href="/">Find a stay</Button></Empty.Content>
    </Empty.Root>
  {:else}
    <div class="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      {#each saved as s (s._id)}
        <div class="flex flex-col gap-2.5">
          <a href="/stays/{s._id}" class="flex flex-col gap-2.5">
            <Photo src={s.photo} seed={s._id} label={s.city} class="aspect-[4/3] w-full rounded-lg" />
            <div class="flex items-start justify-between gap-3">
              <h2 class="text-heading line-clamp-1">{[s.neighborhood, s.city].filter(Boolean).join(', ')}</h2>
              {#if s.rating != null}
                <span class="text-control flex shrink-0 items-center gap-1"><StarIcon class="size-3.5" /> {(s.rating / 20).toFixed(1)}</span>
              {/if}
            </div>
            <div class="text-control text-fg-muted -mt-2 flex flex-col">
              <span class="line-clamp-1">{s.name}</span>
              <span>{s.reviews ? plural(s.reviews, 'review') : 'No reviews yet'}</span>
            </div>
            <p class="text-body"><span class="font-semibold">{money(s.price, currencyFor(s.country_code))}</span> <span class="text-fg-muted">night</span></p>
          </a>
          <div><Button variant="outline" size="sm" onclick={() => remove(s)}>Remove</Button></div>
        </div>
      {/each}
    </div>
  {/if}
</main>
