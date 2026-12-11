<!-- The search page. Everything it shows comes from the address (see +page.js); the buttons and
     forms here only change the address with goto(...). -->
<script>
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { Button } from '@pocket-id/ui/button';
  import { Input } from '@pocket-id/ui/input';
  import { Label } from '@pocket-id/ui/label';
  import { Switch } from '@pocket-id/ui/switch';
  import { Skeleton } from '@pocket-id/ui/skeleton';
  import * as Select from '@pocket-id/ui/select';
  import * as Dialog from '@pocket-id/ui/dialog';
  import * as Empty from '@pocket-id/ui/empty';
  import * as Alert from '@pocket-id/ui/alert';
  import { navigating } from '$app/state';
  import ListingCard from '#lib/ListingCard.svelte';
  import { plural } from '#lib/format.js';
  import SearchIcon from '~icons/solar/magnifier-linear';
  import FilterIcon from '~icons/solar/tuning-2-linear';
  import MapIcon from '~icons/solar/map-point-linear';
  import LeftIcon from '~icons/solar/alt-arrow-left-linear';
  import RightIcon from '~icons/solar/alt-arrow-right-linear';

  let { data } = $props();

  const SORTS = { reviews: 'Most reviewed', rating: 'Top rated', price_asc: 'Price: low to high', price_desc: 'Price: high to low' };
  // The filters in the Filter dialog. Location, sort and page are handled separately.
  const FILTER_KEYS = ['amenity', 'room_type', 'min_accommodates', 'min_beds', 'min_price', 'max_price', 'superhost', 'check_in', 'check_out'];

  const params = $derived(page.url.searchParams);
  const results = $derived(data.results);
  const filters = $derived(data.filters);

  // Where we're searching: an exact market or country, or free text.
  const place = $derived(params.get('market') || params.get('country') || params.get('q') || '');
  // Prices can only be filtered inside one currency (see API.md), so only for a market or country.
  const currency = $derived(
    filters.markets.find(m => m.name === params.get('market'))?.currency ??
      filters.countries.find(c => c.name === params.get('country'))?.currency ??
      null
  );
  const sort = $derived(params.get('sort') || 'reviews');
  const activeFilters = $derived(
    new Set(FILTER_KEYS.filter(k => params.has(k)).map(k => (k.endsWith('_price') ? 'price' : k.startsWith('check_') ? 'dates' : k)))
      .size + Math.max(0, params.getAll('amenity').length - 1) + Math.max(0, params.getAll('room_type').length - 1)
  );

  // Changes the address, which makes +page.js fetch the new results.
  function search(changes, { keepPage = false } = {}) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      next.delete(key);
      for (const v of [value].flat()) if (v !== '' && v != null && v !== false) next.append(key, v);
    }
    if (!keepPage) next.delete('page');
    goto(next.size ? '?' + next : '/', { keepFocus: true });
  }

  // ----- the location box -----
  let placeText = $state('');
  $effect(() => { placeText = place; });
  const placeNames = $derived([...new Set([...filters.markets.map(m => m.name), ...filters.countries.map(c => c.name)])]);

  function searchPlace(text) {
    const t = text.trim();
    if (!t) return;
    const lower = t.toLowerCase();
    const market = filters.markets.find(m => m.name.toLowerCase() === lower);
    const country = filters.countries.find(c => c.name.toLowerCase() === lower);
    // Prices don't carry over from one currency to another.
    search({
      q: market || country ? '' : t,
      market: market?.name ?? '',
      country: !market && country ? country.name : '',
      min_price: '',
      max_price: '',
    });
  }

  // Jordan: Australia, a pool, at least 3 beds, room for Jordan and 5 friends.
  function jordansTrip() {
    const pool = filters.amenities.find(a => /pool/i.test(a.name))?.name;
    goto('?' + new URLSearchParams([['country', 'Australia'], ['amenity', pool], ['min_beds', '3'], ['min_accommodates', '6']]));
  }

  // ----- the Filter dialog: edits a draft, and only changes the search on "Show stays" -----
  let filterOpen = $state(false);
  let draft = $state({});
  const amenityChoices = $derived([
    ...new Set([...filters.amenities.filter(a => /pool/i.test(a.name)), ...filters.amenities.slice(0, 12)].map(a => a.name)),
  ]);

  function openFilters() {
    draft = Object.fromEntries(FILTER_KEYS.map(k => [k, ['amenity', 'room_type'].includes(k) ? params.getAll(k) : params.get(k) ?? '']));
    draft.superhost = params.get('superhost') === 'true';
    filterOpen = true;
  }
  function toggle(list, value) {
    return list.includes(value) ? list.filter(v => v !== value) : [...list, value];
  }
  function applyFilters() {
    filterOpen = false;
    const bothDates = draft.check_in && draft.check_out;
    search({ ...draft, superhost: draft.superhost ? 'true' : '', check_in: bothDates ? draft.check_in : '', check_out: bothDates ? draft.check_out : '' });
  }
  const today = new Date().toLocaleDateString('en-CA');
</script>

<svelte:head><title>{place ? `Stays in ${place}` : 'StayFinder'}</title></svelte:head>

<main class="mx-auto max-w-6xl px-5 pb-16">
  <section class={results || data.error ? 'py-6' : 'pt-20 pb-10'}>
    {#if !results && !data.error}
      <h1 class="font-display text-display-l mb-2">Find the right stay for your group</h1>
      <p class="text-body-l text-fg-muted mb-8">5,555 real Airbnb listings in 9 countries.</p>
    {/if}
    <form class="flex max-w-2xl gap-2" onsubmit={e => { e.preventDefault(); searchPlace(placeText); }}>
      <div class="relative flex-1">
        <MapIcon class="text-fg-muted pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2" />
        <Input bind:value={placeText} list="places" placeholder="City or country, like Porto or Australia" class="ps-10" aria-label="Where to?" autocomplete="off" />
        <datalist id="places">{#each placeNames as name (name)}<option value={name}></option>{/each}</datalist>
      </div>
      <Button type="submit"><SearchIcon /> Search</Button>
    </form>

    {#if !results && !data.error}
      <div class="mt-6 flex flex-wrap items-center gap-2">
        <span class="text-control text-fg-muted me-1">Try</span>
        {#each filters.markets.filter(m => m.currency).slice(0, 8) as market (market.name)}
          <Button variant="outline" size="sm" href="?market={encodeURIComponent(market.name)}">{market.name}</Button>
        {/each}
        <Button variant="ghost" size="sm" onclick={jordansTrip} title="Australia, a pool, 3+ beds, 6 guests">Jordan's trip</Button>
      </div>
    {/if}
  </section>

  {#if data.error}
    <Alert.Root variant="destructive" class="mb-6">
      <Alert.Title>That search didn't work</Alert.Title>
      <Alert.Description>{data.error}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if results}
    <div class="mb-6 flex flex-wrap items-center gap-2">
      <h1 class="text-title me-auto">
        {plural(results.total, 'stay')}{place ? ` in ${place}` : ''}
      </h1>
      <Button variant={activeFilters ? 'secondary' : 'ghost'} size="sm" onclick={openFilters}>
        <FilterIcon /> Filters{activeFilters ? ` (${activeFilters})` : ''}
      </Button>
      <Select.Root type="single" value={sort} onValueChange={v => search({ sort: v === 'reviews' ? '' : v })}>
        <Select.Trigger size="sm" aria-label="Sort">{SORTS[sort]}</Select.Trigger>
        <Select.Content>
          {#each Object.entries(SORTS) as [value, label] (value)}<Select.Item {value} {label} />{/each}
        </Select.Content>
      </Select.Root>
    </div>

    {#if navigating.to}
      <div class="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {#each { length: 8 } as _, i (i)}
          <div class="flex flex-col gap-2"><Skeleton class="aspect-[4/3] rounded-lg" /><Skeleton class="h-4 w-2/3" /><Skeleton class="h-4 w-1/2" /></div>
        {/each}
      </div>
    {:else if results.total === 0}
      <Empty.Root>
        <Empty.Header>
          <Empty.Media variant="icon"><SearchIcon /></Empty.Media>
          <Empty.Title>No stays match</Empty.Title>
          <Empty.Description>Try another place, or loosen the filters.</Empty.Description>
        </Empty.Header>
        {#if activeFilters}
          <Empty.Content><Button variant="outline" onclick={() => search(Object.fromEntries(FILTER_KEYS.map(k => [k, ''])))}>Clear filters</Button></Empty.Content>
        {/if}
      </Empty.Root>
    {:else}
      <div class="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {#each results.listings as listing (listing._id)}<ListingCard {listing} />{/each}
      </div>
    {/if}

    {#if results.pages > 1}
      <div class="mt-12 flex items-center justify-center gap-3">
        <Button variant="outline" size="sm" disabled={results.page <= 1} onclick={() => { search({ page: results.page - 1 }, { keepPage: true }); scrollTo(0, 0); }}>
          <LeftIcon /> Previous
        </Button>
        <span class="text-control text-fg-muted">Page {results.page} of {results.pages}</span>
        <Button variant="outline" size="sm" disabled={results.page >= results.pages} onclick={() => { search({ page: results.page + 1 }, { keepPage: true }); scrollTo(0, 0); }}>
          Next <RightIcon />
        </Button>
      </div>
    {/if}
  {/if}
</main>

<Dialog.Root bind:open={filterOpen}>
  <Dialog.Content class="max-w-(--dialog-lg)">
    <Dialog.Header><Dialog.Title>Filters</Dialog.Title></Dialog.Header>

    <section class="flex flex-col gap-2.5">
      <h3 class="text-heading">Must have</h3>
      <div class="flex flex-wrap gap-1.5">
        {#each amenityChoices as name (name)}
          <Button size="sm" variant={draft.amenity?.includes(name) ? 'default' : 'outline'} aria-pressed={draft.amenity?.includes(name)} onclick={() => (draft.amenity = toggle(draft.amenity, name))}>{name}</Button>
        {/each}
      </div>
    </section>

    <section class="flex flex-col gap-2.5">
      <h3 class="text-heading">Type of place</h3>
      <div class="flex flex-wrap gap-1.5">
        {#each filters.room_types as room (room.name)}
          <Button size="sm" variant={draft.room_type?.includes(room.name) ? 'default' : 'outline'} aria-pressed={draft.room_type?.includes(room.name)} onclick={() => (draft.room_type = toggle(draft.room_type, room.name))}>{room.name}</Button>
        {/each}
      </div>
    </section>

    <section class="grid grid-cols-2 gap-3">
      <div class="flex flex-col gap-1.5"><Label for="guests">Guests, at least</Label><Input id="guests" type="number" min="1" max={filters.max_accommodates} placeholder="Any" bind:value={draft.min_accommodates} /></div>
      <div class="flex flex-col gap-1.5"><Label for="beds">Beds, at least</Label><Input id="beds" type="number" min="0" max={filters.max_beds} placeholder="Any" bind:value={draft.min_beds} /></div>
    </section>

    <section class="flex flex-col gap-1.5">
      <h3 class="text-heading">Price per night {currency ? `(${currency})` : ''}</h3>
      <div class="grid grid-cols-2 gap-3">
        <Input type="number" min="0" placeholder="Min" aria-label="Minimum price" disabled={!currency} bind:value={draft.min_price} />
        <Input type="number" min="0" placeholder="Max" aria-label="Maximum price" disabled={!currency} bind:value={draft.max_price} />
      </div>
      {#if !currency}<p class="text-caption text-fg-muted">Pick a city or country from the suggestions to filter by price.</p>{/if}
    </section>

    <section class="flex flex-col gap-1.5">
      <h3 class="text-heading">Free on these dates</h3>
      <div class="grid grid-cols-2 gap-3">
        <Input type="date" min={today} aria-label="Check in" bind:value={draft.check_in} />
        <Input type="date" min={draft.check_in || today} aria-label="Check out" bind:value={draft.check_out} />
      </div>
    </section>

    <label class="flex items-center justify-between gap-4">
      <span class="text-heading">Superhosts only</span>
      <Switch bind:checked={draft.superhost} />
    </label>

    <Dialog.Footer>
      <Button variant="ghost" class="me-auto" onclick={() => { draft = { amenity: [], room_type: [], superhost: false }; }}>Clear all</Button>
      <Button onclick={applyFilters}>Show stays</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
