<!-- The stay page, /stays/<id>: everything about one listing, and a card to book it.
     Data: GET /api/listings/:id (in +page.js), GET /api/listings/:id/availability (booked nights),
     POST /api/me/bookings (Reserve) and PUT/DELETE /api/me/bookmarks/:id (Save). -->
<script>
  import { goto } from '$app/navigation';
  import { today, getLocalTimeZone, parseDate } from '@internationalized/date';
  import { toast } from 'svelte-sonner';
  import { Button } from '@pocket-id/ui/button';
  import { Badge } from '@pocket-id/ui/badge';
  import { Separator } from '@pocket-id/ui/separator';
  import * as Avatar from '@pocket-id/ui/avatar';
  import * as Dialog from '@pocket-id/ui/dialog';
  import * as Alert from '@pocket-id/ui/alert';
  import { api } from '#lib/api.js';
  import { session } from '#lib/session.svelte.js';
  import { money, plural, longDate, monthYear } from '#lib/format.js';
  import Photo from '#lib/Photo.svelte';
  import DatePicker from '#lib/DatePicker.svelte';
  import StarIcon from '~icons/solar/star-bold';
  import HeartIcon from '~icons/solar/heart-linear';
  import HeartFullIcon from '~icons/solar/heart-bold';
  import BackIcon from '~icons/solar/alt-arrow-left-linear';
  import MapIcon from '~icons/solar/map-point-linear';
  import CheckIcon from '~icons/solar/check-circle-linear';
  import ShieldIcon from '~icons/solar/shield-check-linear';
  import ClockIcon from '~icons/solar/clock-circle-linear';

  let { data } = $props();
  const l = $derived(data.listing);

  // ----- Save (bookmark) -----
  // Starts as the server's answer; the Save button changes it right away.
  let bookmarked = $derived(data.listing.bookmarked);

  async function toggleSave() {
    if (!session.user) return goto('/login');
    const was = bookmarked;
    bookmarked = !was;
    try {
      await api(`/api/me/bookmarks/${l._id}`, { method: was ? 'DELETE' : 'PUT' });
      toast.success(was ? 'Removed from your saved places' : 'Saved', was ? undefined : { action: { label: 'View saved', onClick: () => goto('/saved') } });
    } catch (err) {
      bookmarked = was;
      toast.error(err.message);
    }
  }

  // ----- Booked nights, from GET /api/listings/:id/availability (the next 12 months) -----
  let availability = $state(null);

  async function loadAvailability(id) {
    try {
      availability = await api(`/api/listings/${id}/availability`);
    } catch (err) {
      toast.error('Could not load the calendar: ' + err.message);
    }
  }
  $effect(() => {
    loadAvailability(l._id);
  });

  // Every booked night as text ('2027-01-10'). A booking covers check_in up to, not including, check_out.
  const bookedNights = $derived.by(() => {
    const nights = new Set();
    for (const b of availability?.booked ?? []) {
      for (let d = parseDate(b.check_in); d.compare(parseDate(b.check_out)) < 0; d = d.add({ days: 1 })) {
        nights.add(d.toString());
      }
    }
    return nights;
  });

  // ----- The booking card -----
  const first = today(getLocalTimeZone());
  const lastNight = $derived(availability ? parseDate(availability.to) : first.add({ years: 1 }));
  let checkIn = $state('');
  let checkOut = $state('');
  let checkOutOpen = $state(false);
  let guests = $state(1);
  let booking = $state(false);
  let confirmed = $state(null);

  // Check-out: at least minimum_nights after check-in, at most maximum_nights, and not past the
  // first booked night after check-in (someone else checks in that day, which is fine for us).
  const firstBookedAfter = $derived.by(() => {
    if (!checkIn) return null;
    return [...bookedNights].filter(n => n >= checkIn).sort()[0] ?? null;
  });
  const checkOutMin = $derived(checkIn ? parseDate(checkIn).add({ days: Math.max(1, l.minimum_nights ?? 1) }) : undefined);
  const checkOutMax = $derived.by(() => {
    if (!checkIn) return undefined;
    let max = parseDate(checkIn).add({ days: l.maximum_nights ?? 365 });
    if (lastNight.add({ days: 1 }).compare(max) < 0) max = lastNight.add({ days: 1 });
    if (firstBookedAfter && parseDate(firstBookedAfter).compare(max) < 0) max = parseDate(firstBookedAfter);
    return max;
  });

  function pickedCheckIn(value) {
    // Keep the old check-out only if it still works with the new check-in.
    const co = checkOut && parseDate(checkOut);
    if (!co || co.compare(checkOutMin) < 0 || co.compare(checkOutMax) > 0) checkOut = '';
    if (value && !checkOut) checkOutOpen = true;
  }

  const nights = $derived(checkIn && checkOut ? parseDate(checkOut).compare(parseDate(checkIn)) : 0);
  // The same sum the server does when you book (see POST /api/me/bookings in API.md).
  const extraGuests = $derived(Math.max(0, guests - (l.guests_included ?? 1)));
  const extraFee = $derived((l.extra_people ?? 0) * extraGuests);
  const total = $derived(nights * (l.price + extraFee) + (l.cleaning_fee ?? 0));

  async function reserve() {
    if (!session.user) return goto('/login');
    booking = true;
    try {
      const res = await api('/api/me/bookings', {
        method: 'POST',
        body: { listing_id: l._id, check_in: checkIn, check_out: checkOut, guests },
      });
      confirmed = res.booking;
      checkIn = checkOut = '';
      toast.success('Booked!', { description: `${longDate(confirmed.check_in)} to ${longDate(confirmed.check_out)}` });
      loadAvailability(l._id);
    } catch (err) {
      toast.error(err.message);
      if (err.status === 409) loadAvailability(l._id); // someone else just took those nights
    } finally {
      booking = false;
    }
  }

  // ----- Page text -----
  const facts = $derived(
    [
      plural(l.accommodates, 'guest'),
      l.bedrooms != null && (l.bedrooms === 0 ? 'Studio' : plural(l.bedrooms, 'bedroom')),
      l.beds != null && plural(l.beds, 'bed'),
      l.bathrooms != null && plural(l.bathrooms, 'bath'),
    ].filter(Boolean)
  );
  const SCORES = [
    ['score_cleanliness', 'Cleanliness'], ['score_accuracy', 'Accuracy'], ['score_checkin', 'Check-in'],
    ['score_communication', 'Communication'], ['score_location', 'Location'], ['score_value', 'Value'],
  ];
  const sections = $derived(
    [['The neighborhood', l.neighborhood_overview], ['Getting around', l.transit], ['House rules', l.house_rules]].filter(([, text]) => text)
  );
  const nice = text => (text ? text[0].toUpperCase() + text.slice(1).replaceAll('_', ' ') : '');
  let showAllAbout = $state(false);
  let amenitiesOpen = $state(false);
</script>

<svelte:head><title>{l.name}</title></svelte:head>

<main class="mx-auto max-w-6xl px-5 pt-4 pb-20">
  <Button variant="ghost" size="sm" class="-ms-3 mb-2" onclick={() => history.back()}><BackIcon /> Back</Button>

  <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 class="font-display text-display-m">{l.name}</h1>
      <p class="text-control text-fg-muted mt-1 flex flex-wrap items-center gap-x-2">
        {#if l.rating != null}
          <span class="text-fg flex items-center gap-1"><StarIcon class="size-3.5" /> {(l.rating / 20).toFixed(1)}</span>
          <span>·</span>
          <a href="#reviews" class="underline underline-offset-2">{plural(l.reviews_count, 'review')}</a>
          <span>·</span>
        {/if}
        {#if l.host.is_superhost}<span>Superhost</span><span>·</span>{/if}
        <span>{[l.neighborhood, l.city, l.country].filter(Boolean).join(', ')}</span>
      </p>
    </div>
    <Button variant="ghost" size="sm" onclick={toggleSave} aria-pressed={!!bookmarked}>
      {#if bookmarked}<HeartFullIcon class="text-danger-solid" /> Saved{:else}<HeartIcon /> Save{/if}
    </Button>
  </div>

  <Photo src={l.photo} seed={l._id} label={l.city} class="mb-10 aspect-[2/1] max-h-[480px] w-full rounded-xl" />

  <div class="grid gap-12 lg:grid-cols-[1fr_380px]">
    <!-- Left: about the place -->
    <div class="flex min-w-0 flex-col gap-8">
      <section>
        <h2 class="text-title">{l.room_type} in {l.neighborhood || l.city}</h2>
        <p class="text-body text-fg-muted">{facts.join(' · ')}</p>
        <div class="mt-3 flex flex-wrap gap-1.5">
          <Badge>{l.property_type}</Badge>
          {#if l.bed_type}<Badge variant="outline">{l.bed_type}</Badge>{/if}
          {#if l.cancellation_policy}<Badge variant="outline">{nice(l.cancellation_policy)} cancellation</Badge>{/if}
        </div>
      </section>

      <Separator />

      <section class="flex items-start gap-4">
        <Avatar.Root size="lg" class="size-12">
          <Avatar.Image src={l.host.picture} alt="" />
          <Avatar.Fallback>{l.host.name?.[0]}</Avatar.Fallback>
        </Avatar.Root>
        <div class="min-w-0">
          <h2 class="text-heading">Hosted by {l.host.name}</h2>
          <p class="text-control text-fg-muted flex flex-wrap gap-x-4 gap-y-1">
            {#if l.host.is_superhost}<span class="flex items-center gap-1"><StarIcon class="size-3.5" /> Superhost</span>{/if}
            {#if l.host.identity_verified}<span class="flex items-center gap-1"><ShieldIcon class="size-4" /> Identity verified</span>{/if}
            {#if l.host.response_time}
              <span class="flex items-center gap-1"><ClockIcon class="size-4" /> Responds {l.host.response_time}{l.host.response_rate != null ? ` (${l.host.response_rate}%)` : ''}</span>
            {/if}
          </p>
          {#if l.host.about}<p class="text-control text-fg-muted mt-2 line-clamp-3 whitespace-pre-line">{l.host.about}</p>{/if}
        </div>
      </section>

      <Separator />

      {#if l.description}
        <section>
          <h2 class="text-title mb-2">About this place</h2>
          <p class="text-body whitespace-pre-line {showAllAbout ? '' : 'line-clamp-6'}">{l.description}</p>
          <Button variant="link" class="mt-1" onclick={() => (showAllAbout = !showAllAbout)}>{showAllAbout ? 'Show less' : 'Show more'}</Button>
        </section>
      {/if}

      {#each sections as [title, text] (title)}
        <section>
          <h2 class="text-heading mb-1">{title}</h2>
          <p class="text-body text-fg-muted line-clamp-5 whitespace-pre-line">{text}</p>
        </section>
      {/each}

      <Separator />

      <section>
        <h2 class="text-title mb-3">What this place offers</h2>
        <ul class="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
          {#each l.amenities.slice(0, 10) as amenity (amenity)}
            <li class="text-body flex items-center gap-2.5"><CheckIcon class="text-fg-muted size-4.5 shrink-0" /> {amenity}</li>
          {/each}
        </ul>
        {#if l.amenities.length > 10}
          <Button variant="outline" class="mt-4" onclick={() => (amenitiesOpen = true)}>Show all {l.amenities.length} amenities</Button>
        {/if}
      </section>

      <Separator />

      <section id="reviews" class="scroll-mt-20">
        <h2 class="text-title mb-4 flex items-center gap-2">
          {#if l.rating != null}<StarIcon class="size-4.5" /> {(l.rating / 20).toFixed(1)} ·{/if}
          {l.reviews_count ? plural(l.reviews_count, 'review') : 'No reviews yet'}
        </h2>
        {#if l.rating != null}
          <div class="mb-8 grid gap-x-10 gap-y-2.5 sm:grid-cols-2">
            {#each SCORES.filter(([key]) => l[key] != null) as [key, label] (key)}
              <div class="text-control flex items-center gap-3">
                <span class="w-32 shrink-0">{label}</span>
                <span class="bg-fill-selected h-1 flex-1 overflow-hidden rounded-full"><span class="bg-fg block h-full" style="width: {l[key] * 10}%"></span></span>
                <span class="w-8 text-end">{l[key]}/10</span>
              </div>
            {/each}
          </div>
        {/if}
        <div class="grid gap-x-10 gap-y-7 sm:grid-cols-2">
          {#each l.latest_reviews as review (review._id)}
            <article>
              <div class="mb-1.5 flex items-center gap-2.5">
                <Avatar.Root><Avatar.Fallback>{review.reviewer?.[0]}</Avatar.Fallback></Avatar.Root>
                <div>
                  <p class="text-heading">{review.reviewer}</p>
                  <p class="text-caption text-fg-muted">{monthYear(review.date)}</p>
                </div>
              </div>
              <p class="text-body line-clamp-4 whitespace-pre-line">{review.comments}</p>
            </article>
          {/each}
        </div>
      </section>

      <Separator />

      <section>
        <h2 class="text-title mb-1">Where you'll be</h2>
        <p class="text-body text-fg-muted mb-3">
          {l.street}{l.is_location_exact ? '' : ' (the exact spot is shared after booking)'}
        </p>
        {#if l.latitude != null}
          <Button variant="outline" href="https://www.openstreetmap.org/?mlat={l.latitude}&mlon={l.longitude}#map=15/{l.latitude}/{l.longitude}" target="_blank" rel="noopener">
            <MapIcon /> Open in a map
          </Button>
        {/if}
      </section>
    </div>

    <!-- Right: the booking card -->
    <aside class="lg:sticky lg:top-24 lg:self-start">
      <div class="border-border bg-surface-raised shadow-popover flex flex-col gap-4 rounded-xl border p-6">
        <p><span class="text-display-s font-semibold">{money(l.price, l.currency)}</span> <span class="text-fg-muted">night</span></p>

        {#if confirmed}
          <Alert.Root>
            <CheckIcon />
            <Alert.Title>You're booked</Alert.Title>
            <Alert.Description>
              {longDate(confirmed.check_in)} to {longDate(confirmed.check_out)} · {plural(confirmed.guests, 'guest')} ·
              {money(confirmed.total_price, l.currency)} total.
              <a href="/trips/{confirmed._id}" class="text-fg underline underline-offset-2">See your trip</a>
            </Alert.Description>
          </Alert.Root>
        {/if}

        {#if l.is_yours}
          <p class="text-body text-fg-muted">This is your listing, so you can't book it.</p>
        {:else}
          <div class="border-border grid grid-cols-2 rounded-md border">
            <div class="border-border border-e">
              <DatePicker
                label="Check-in"
                bind:value={checkIn}
                minValue={first}
                maxValue={lastNight}
                isDateUnavailable={d => bookedNights.has(d.toString())}
                onchange={pickedCheckIn}
              />
            </div>
            <DatePicker
              label="Check-out"
              bind:value={checkOut}
              bind:open={checkOutOpen}
              disabled={!checkIn}
              minValue={checkOutMin}
              maxValue={checkOutMax}
            />
          </div>

          <div class="flex items-center justify-between">
            <div>
              <p class="text-heading">Guests</p>
              <p class="text-caption text-fg-muted">Sleeps up to {l.accommodates}</p>
            </div>
            <div class="flex items-center gap-3">
              <Button variant="outline" size="icon-sm" aria-label="One guest fewer" disabled={guests <= 1} onclick={() => guests--}>−</Button>
              <span class="w-5 text-center" aria-live="polite">{guests}</span>
              <Button variant="outline" size="icon-sm" aria-label="One guest more" disabled={guests >= l.accommodates} onclick={() => guests++}>+</Button>
            </div>
          </div>

          {#if session.user === null}
            <Button href="/login" class="w-full">Log in to book</Button>
          {:else}
            <Button class="w-full" disabled={!nights || booking} isLoading={booking} onclick={reserve}>
              {nights ? 'Reserve' : 'Pick your dates'}
            </Button>
          {/if}

          {#if nights}
            <div class="text-body flex flex-col gap-1.5">
              <p class="flex justify-between"><span>{money(l.price + extraFee, l.currency)} × {plural(nights, 'night')}</span><span>{money(nights * (l.price + extraFee), l.currency)}</span></p>
              {#if extraFee}<p class="text-caption text-fg-muted -mt-1">Includes {money(l.extra_people, l.currency)} a night for each guest over {l.guests_included}</p>{/if}
              {#if l.cleaning_fee}<p class="flex justify-between"><span>Cleaning fee</span><span>{money(l.cleaning_fee, l.currency)}</span></p>{/if}
              <Separator class="my-1" />
              <p class="text-heading flex justify-between"><span>Total</span><span>{money(total, l.currency)}</span></p>
            </div>
          {:else}
            <p class="text-caption text-fg-muted">
              {l.minimum_nights > 1 ? `Stays of at least ${l.minimum_nights} nights.` : ''}
              Crossed-out dates are already booked.
            </p>
          {/if}
        {/if}
      </div>
    </aside>
  </div>
</main>

<Dialog.Root bind:open={amenitiesOpen}>
  <Dialog.Content>
    <Dialog.Header><Dialog.Title>What this place offers</Dialog.Title></Dialog.Header>
    <ul class="flex flex-col gap-2.5">
      {#each l.amenities as amenity (amenity)}
        <li class="text-body flex items-center gap-2.5"><CheckIcon class="text-fg-muted size-4.5 shrink-0" /> {amenity}</li>
      {/each}
    </ul>
  </Dialog.Content>
</Dialog.Root>
