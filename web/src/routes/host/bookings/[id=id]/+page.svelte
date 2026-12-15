<!-- One booking at your listing, for hosts:
       GET  /api/host/bookings/:id          the booking (guests appear by display name only)
       POST /api/host/bookings/:id/cancel   cancel it; only a confirmed booking, before its check-in day
     The conversation with the guest is at /inbox/<id>. -->
<script>
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { Badge } from '@pocket-id/ui/badge';
  import { Button } from '@pocket-id/ui/button';
  import { Separator } from '@pocket-id/ui/separator';
  import { Skeleton } from '@pocket-id/ui/skeleton';
  import * as Alert from '@pocket-id/ui/alert';
  import * as Dialog from '@pocket-id/ui/dialog';
  import { toast } from 'svelte-sonner';
  import Photo from '#lib/Photo.svelte';
  import { api } from '#lib/api.js';
  import { session } from '#lib/session.svelte.js';
  import { currencyFor } from '#lib/currency.js';
  import { money, plural, longDate } from '#lib/format.js';
  import BackIcon from '~icons/solar/alt-arrow-left-linear';
  import ChatIcon from '~icons/solar/chat-round-dots-linear';

  const id = $derived(page.params.id);
  let booking = $state(null);
  let error = $state('');
  let confirmOpen = $state(false);
  let cancelling = $state(false);

  $effect(() => { if (session.user === null) goto(`/login?next=/host/bookings/${id}`, { replaceState: true }); });

  $effect(() => {
    if (!session.user) return;
    booking = null;
    error = '';
    api(`/api/host/bookings/${id}`)
      .then(data => (booking = data.booking))
      .catch(err => (error = err.message));
  });

  const today = new Date().toLocaleDateString('en-CA');
  const b = $derived(booking);
  const currency = $derived(b ? currencyFor(b.listing.country_code) : null);
  const canCancel = $derived(b && b.status === 'confirmed' && b.check_in > today);
  // What the total is made of. Anything left after nights and cleaning is the extra-guest fee.
  const staySubtotal = $derived(b ? b.nights * b.nightly_price : 0);
  const extras = $derived(b ? Math.max(0, b.total_price - staySubtotal - (b.cleaning_fee ?? 0)) : 0);

  async function cancel() {
    cancelling = true;
    try {
      const data = await api(`/api/host/bookings/${id}/cancel`, { method: 'POST' });
      booking = data.booking;
      confirmOpen = false;
      toast.success('Booking cancelled. The guest sees it as cancelled by the host.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      cancelling = false;
    }
  }
</script>

<svelte:head><title>Guest booking</title></svelte:head>

<main class="mx-auto max-w-3xl px-5 pb-16">
  <div class="py-6"><Button variant="ghost" size="sm" href="/host"><BackIcon /> Hosting</Button></div>

  {#if error}
    <Alert.Root variant="destructive"><Alert.Title>Couldn't load this booking</Alert.Title><Alert.Description>{error}</Alert.Description></Alert.Root>
  {:else if !b}
    <Skeleton class="mb-6 h-24 w-full rounded-xl" />
    <Skeleton class="mb-2 h-6 w-1/2" /><Skeleton class="h-4 w-1/3" />
  {:else}
    <div class="mb-6 flex items-start justify-between gap-4">
      <div>
        <p class="text-caption text-fg-muted">Booking #{b._id} · made {longDate(b.created_at)}</p>
        <h1 class="font-display text-display-s">{b.guest.display_name}</h1>
        <p class="text-body text-fg-muted">{plural(b.guests, 'guest')} · {plural(b.nights, 'night')}</p>
      </div>
      <Badge>{b.status === 'cancelled' ? 'Cancelled' : b.upcoming ? 'Confirmed' : 'Past'}</Badge>
    </div>

    <a href="/stays/{b.listing._id}" class="border-border hover:bg-fill-selected mb-6 flex items-center gap-4 rounded-xl border p-3 transition-colors">
      <Photo src={b.listing.photo} seed={b.listing._id} class="size-16 shrink-0 rounded-lg" />
      <div class="min-w-0">
        <p class="text-heading line-clamp-1">{b.listing.name}</p>
        <p class="text-caption text-fg-muted">{[b.listing.neighborhood, b.listing.city].filter(Boolean).join(', ')}</p>
      </div>
    </a>

    {#if b.status === 'cancelled'}
      <Alert.Root class="mb-6">
        <Alert.Title>This booking was cancelled</Alert.Title>
        <Alert.Description>{b.cancelled_by === 'host' ? 'You cancelled it.' : 'The guest cancelled it.'} {longDate(b.cancelled_at)}.</Alert.Description>
      </Alert.Root>
    {/if}

    <div class="border-border grid grid-cols-3 gap-4 rounded-xl border p-5">
      <div><p class="text-caption text-fg-muted">Check-in</p><p class="text-body">{longDate(b.check_in)}</p></div>
      <div><p class="text-caption text-fg-muted">Check-out</p><p class="text-body">{longDate(b.check_out)}</p></div>
      <div><p class="text-caption text-fg-muted">Guests</p><p class="text-body">{b.guests}</p></div>
    </div>

    <div class="text-body mt-6 flex flex-col gap-1.5">
      <p class="flex justify-between"><span>{money(b.nightly_price, currency)} × {plural(b.nights, 'night')}</span><span>{money(staySubtotal, currency)}</span></p>
      {#if extras}<p class="flex justify-between"><span>Extra guests</span><span>{money(extras, currency)}</span></p>{/if}
      {#if b.cleaning_fee}<p class="flex justify-between"><span>Cleaning fee</span><span>{money(b.cleaning_fee, currency)}</span></p>{/if}
      <Separator class="my-1" />
      <p class="text-heading flex justify-between"><span>Guest pays</span><span>{money(b.total_price, currency)}</span></p>
    </div>

    <div class="mt-8 flex flex-wrap gap-3">
      <Button href="/inbox/{b._id}"><ChatIcon /> Message the guest</Button>
      {#if canCancel}<Button variant="outline" onclick={() => (confirmOpen = true)}>Cancel booking</Button>{/if}
    </div>
  {/if}
</main>

<Dialog.Root bind:open={confirmOpen}>
  <Dialog.Content>
    <Dialog.Header><Dialog.Title>Cancel this guest's booking?</Dialog.Title></Dialog.Header>
    <p class="text-body text-fg-muted">The guest sees it as cancelled by you, and the nights become available to other guests again.</p>
    <Dialog.Footer>
      <Button variant="ghost" onclick={() => (confirmOpen = false)}>Keep it</Button>
      <Button onclick={cancel} isLoading={cancelling} disabled={cancelling}>Yes, cancel</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
