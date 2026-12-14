<!-- One conversation (the message thread of booking <id>), for its guest or its host:
       GET  /api/bookings/:id/messages          the whole thread when the page opens
       GET  /api/bookings/:id/messages?after=N  every 5 seconds: only messages newer than N
       POST /api/bookings/:id/messages          send { body }
       POST /api/bookings/:id/messages/read     mark the other side's messages as read
     The server decides who you are in the thread and whether it is still open (can_send). -->
<script>
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { tick } from 'svelte';
  import { Button } from '@pocket-id/ui/button';
  import { Skeleton } from '@pocket-id/ui/skeleton';
  import { Textarea } from '@pocket-id/ui/textarea';
  import * as Alert from '@pocket-id/ui/alert';
  import { toast } from 'svelte-sonner';
  import Photo from '#lib/Photo.svelte';
  import { api } from '#lib/api.js';
  import { session } from '#lib/session.svelte.js';
  import { longDate, when } from '#lib/format.js';
  import BackIcon from '~icons/solar/alt-arrow-left-linear';
  import SendIcon from '~icons/solar/plain-linear';

  const id = $derived(page.params.id);
  let thread = $state(null);     // everything from the server except the messages
  let messages = $state([]);
  let error = $state('');
  let draft = $state('');
  let sending = $state(false);
  let list = $state(null);       // the scrolling box of messages

  $effect(() => { if (session.user === null) goto(`/login?next=/inbox/${id}`, { replaceState: true }); });

  // Scroll the message box to the newest message.
  async function scrollDown() {
    await tick();
    if (list) list.scrollTop = list.scrollHeight;
  }

  // Tell the server we have seen the other side's messages (only if some are unread).
  function markRead() {
    if (messages.some(m => !m.mine && !m.read_at)) {
      api(`/api/bookings/${id}/messages/read`, { method: 'POST' }).catch(() => {});
    }
  }

  // Add messages we don't have yet (sending and polling can both bring the same one).
  function add(newOnes) {
    const known = new Set(messages.map(m => m._id));
    const fresh = newOnes.filter(m => !known.has(m._id));
    if (fresh.length) { messages = [...messages, ...fresh]; scrollDown(); }
    return fresh;
  }

  // Load the whole thread, then ask for newer messages every 5 seconds.
  $effect(() => {
    if (!session.user) return;
    const bookingId = id;
    thread = null; messages = []; error = '';
    let stopped = false;

    api(`/api/bookings/${bookingId}/messages`)
      .then(data => {
        if (stopped) return;
        const { messages: all, ...rest } = data;
        thread = rest;
        messages = all;
        scrollDown();
        markRead();
      })
      .catch(err => (error = err.message));

    const timer = setInterval(async () => {
      if (!thread) return;
      const last = messages.at(-1)?._id ?? 0;
      try {
        const data = await api(`/api/bookings/${bookingId}/messages?after=${last}`);
        if (stopped) return;
        const { messages: newer, ...rest } = data;
        thread = rest;   // can_send may have changed (for example, the booking was cancelled)
        if (add(newer).some(m => !m.mine)) {
          // They wrote back, so they have read ours: load the whole thread once to update "Read".
          const full = await api(`/api/bookings/${bookingId}/messages`);
          if (stopped) return;
          messages = full.messages;
          markRead();
        }
      } catch { /* try again on the next tick */ }
    }, 5000);

    return () => { stopped = true; clearInterval(timer); };
  });

  async function send(event) {
    event?.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    sending = true;
    try {
      const data = await api(`/api/bookings/${id}/messages`, { method: 'POST', body: { body } });
      add([data.message]);
      draft = '';
    } catch (err) {
      toast.error(err.message);
      if (err.status === 409) thread = { ...thread, can_send: false };
    } finally {
      sending = false;
    }
  }

  // Enter sends; Shift+Enter starts a new line.
  function onKeydown(event) {
    if (event.key === 'Enter' && !event.shiftKey) send(event);
  }

  const t = $derived(thread);
  // Why a closed thread is closed, in the same words the server uses.
  const closedReason = $derived(
    !t || t.can_send ? '' :
    t.status === 'cancelled' ? 'This booking was cancelled.' :
    t.guest_account_closed ? 'The guest closed their account.' :
    'It has been more than 30 days since check-out.'
  );
  // The newest of my messages the other side has read gets a small "Read" note.
  const lastReadId = $derived(messages.findLast(m => m.mine && m.read_at)?._id);
  // Show the date above the first message of each day.
  const day = value => new Date(value).toDateString();
</script>

<svelte:head><title>{t ? `Messages with ${t.with_name}` : 'Messages'}</title></svelte:head>

<main class="mx-auto flex h-[calc(100dvh-4rem)] max-w-3xl flex-col px-5 pb-5">
  <div class="py-4"><Button variant="ghost" size="sm" href="/inbox"><BackIcon /> Inbox</Button></div>

  {#if error}
    <Alert.Root variant="destructive"><Alert.Title>Couldn't load this conversation</Alert.Title><Alert.Description>{error}</Alert.Description></Alert.Root>
  {:else if !t}
    <Skeleton class="mb-4 h-20 w-full rounded-xl" />
    <Skeleton class="w-full flex-1 rounded-xl" />
  {:else}
    <!-- Who this is with, and which booking it is about. -->
    <div class="border-border flex items-center gap-4 rounded-xl border p-3">
      <Photo src={t.listing.photo} seed={t.listing._id} class="size-16 shrink-0 rounded-lg" />
      <div class="min-w-0 flex-1">
        <h1 class="text-heading line-clamp-1">{t.with_name}</h1>
        <p class="text-caption text-fg-muted line-clamp-1">
          {t.your_role === 'host' ? 'Your guest at' : 'Your host for'}
          <a href="/stays/{t.listing._id}" class="underline underline-offset-2">{t.listing.name}</a>
        </p>
        <p class="text-caption text-fg-muted">{longDate(t.check_in)} to {longDate(t.check_out)}</p>
      </div>
      {#if t.your_role === 'guest'}
        <Button variant="outline" size="sm" href="/trips/{t.booking_id}">Trip</Button>
      {:else}
        <Button variant="outline" size="sm" href="/host/bookings/{t.booking_id}">Booking</Button>
      {/if}
    </div>

    <!-- The messages, oldest at the top. Mine are on the right. -->
    <div bind:this={list} class="flex flex-1 flex-col gap-1 overflow-y-auto py-4">
      {#if messages.length === 0}
        <p class="text-body text-fg-muted m-auto text-center">
          No messages yet.{t.can_send ? ` Say hello to ${t.with_name}.` : ''}
        </p>
      {/if}
      {#each messages as m, i (m._id)}
        {#if i === 0 || day(m.created_at) !== day(messages[i - 1].created_at)}
          <p class="text-caption text-fg-muted my-2 text-center">{longDate(m.created_at)}</p>
        {/if}
        <div class="flex flex-col {m.mine ? 'items-end' : 'items-start'}">
          <p
            class="text-body max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2
                   {m.mine ? 'bg-primary text-primary-fg rounded-br-sm' : 'bg-fill-muted rounded-bl-sm'}"
          >{m.body}</p>
          <span class="text-caption text-fg-subtle px-1">
            {when(m.created_at)}{m._id === lastReadId ? ' · Read' : ''}
          </span>
        </div>
      {/each}
    </div>

    <!-- The send box, or why you can't send. -->
    {#if t.can_send}
      <form onsubmit={send} class="flex items-end gap-2">
        <Textarea
          bind:value={draft}
          onkeydown={onKeydown}
          maxlength={2000}
          rows={2}
          placeholder="Write a message to {t.with_name}"
          class="min-h-0 resize-none"
        />
        <Button type="submit" isLoading={sending} disabled={sending || !draft.trim()}><SendIcon /> Send</Button>
      </form>
      {#if draft.length > 1800}<p class="text-caption text-fg-muted mt-1 text-end">{draft.length} / 2000</p>{/if}
    {:else}
      <Alert.Root>
        <Alert.Title>This conversation is closed</Alert.Title>
        <Alert.Description>{closedReason} You can still read it, but no one can send new messages.</Alert.Description>
      </Alert.Root>
    {/if}
  {/if}
</main>
