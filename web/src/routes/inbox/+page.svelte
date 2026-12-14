<!-- Your inbox: GET /api/me/messages. One row per booking that has messages, newest activity
     first, whether you are its guest or its host. Each row opens /inbox/<booking id>.
     The list asks the server again every 15 seconds, so new messages show up on their own. -->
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
  import { longDate, when } from '#lib/format.js';
  import ChatIcon from '~icons/solar/chat-round-dots-linear';

  let inbox = $state(null);   // { total, unread, threads } once loaded; null while loading
  let error = $state('');

  $effect(() => { if (session.user === null) goto('/login?next=/inbox', { replaceState: true }); });

  function load() {
    api('/api/me/messages')
      .then(data => { inbox = data; error = ''; })
      .catch(err => (error = err.message));
  }

  // Load once signed in, then every 15 seconds while this page is open.
  $effect(() => {
    if (!session.user) return;
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  });

  const place = l => [l.neighborhood, l.city].filter(Boolean).join(', ');
</script>

<svelte:head><title>{inbox?.unread ? `(${inbox.unread}) ` : ''}Inbox</title></svelte:head>

<main class="mx-auto max-w-3xl px-5 pb-16">
  <div class="flex items-baseline gap-3 py-8">
    <h1 class="font-display text-display-s">Inbox</h1>
    {#if inbox?.unread}<Badge>{inbox.unread} unread</Badge>{/if}
  </div>

  {#if error && !inbox}
    <Alert.Root variant="destructive"><Alert.Title>Couldn't load your inbox</Alert.Title><Alert.Description>{error}</Alert.Description></Alert.Root>
  {:else if inbox === null}
    <div class="flex flex-col gap-3">
      {#each { length: 4 } as _, i (i)}<Skeleton class="h-24 w-full rounded-xl" />{/each}
    </div>
  {:else if inbox.threads.length === 0}
    <Empty.Root>
      <Empty.Header>
        <Empty.Media variant="icon"><ChatIcon /></Empty.Media>
        <Empty.Title>No messages yet</Empty.Title>
        <Empty.Description>To write to a host, open one of your trips and choose "Message the host".</Empty.Description>
      </Empty.Header>
      <Empty.Content><Button href="/trips">Your trips</Button></Empty.Content>
    </Empty.Root>
  {:else}
    <div class="flex flex-col gap-3">
      {#each inbox.threads as t (t.booking_id)}
        {@const last = t.last_message}
        <a href="/inbox/{t.booking_id}" class="border-border hover:bg-fill-selected flex gap-4 rounded-xl border p-3 transition-colors">
          <Photo src={t.listing.photo} seed={t.listing._id} class="size-20 shrink-0 rounded-lg" />
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <div class="flex items-baseline justify-between gap-3">
              <h2 class="text-heading line-clamp-1 {t.unread ? '' : 'font-normal'}">{t.with_name}</h2>
              <span class="text-caption text-fg-muted shrink-0">{when(last.created_at)}</span>
            </div>
            <p class="text-caption text-fg-muted line-clamp-1">
              {t.your_role === 'host' ? 'Your guest' : 'Your host'} · {place(t.listing)} · {longDate(t.check_in)}
            </p>
            <div class="flex items-center justify-between gap-3">
              <p class="text-control line-clamp-1 {t.unread ? 'text-fg' : 'text-fg-muted'}">
                {last.mine ? 'You: ' : ''}{last.body}
              </p>
              {#if t.unread}<Badge>{t.unread}</Badge>{:else if !t.can_send}<Badge variant="outline">Closed</Badge>{/if}
            </div>
          </div>
        </a>
      {/each}
    </div>
  {/if}
</main>
