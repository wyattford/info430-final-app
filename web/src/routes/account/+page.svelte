<!-- Your account. Kept small: who you are, and Sign out (POST /api/auth/logout).
     The API also has PATCH /api/me, POST /api/me/password, GET /api/me/sessions,
     POST /api/auth/logout-all and DELETE /api/me if you want to add those later. -->
<script>
  import { goto } from '$app/navigation';
  import { Button } from '@pocket-id/ui/button';
  import { Skeleton } from '@pocket-id/ui/skeleton';
  import { toast } from 'svelte-sonner';
  import { api } from '#lib/api.js';
  import { session } from '#lib/session.svelte.js';
  import { longDate } from '#lib/format.js';

  let busy = $state(false);

  $effect(() => { if (session.user === null) goto('/login?next=/account', { replaceState: true }); });

  async function signOut() {
    busy = true;
    try {
      await api('/api/auth/logout', { method: 'POST' });
      session.user = null;
      goto('/');
    } catch (err) {
      toast.error(err.message);
      busy = false;
    }
  }
</script>

<svelte:head><title>Your account</title></svelte:head>

<main class="mx-auto max-w-md px-5 py-16">
  <h1 class="font-display text-display-s mb-8">Your account</h1>
  {#if session.user}
    <dl class="border-border bg-surface-raised mb-8 flex flex-col gap-4 rounded-xl border p-6">
      <div><dt class="text-caption text-fg-muted">Name</dt><dd class="text-body">{session.user.display_name}</dd></div>
      <div><dt class="text-caption text-fg-muted">Email</dt><dd class="text-body">{session.user.email}</dd></div>
      {#if session.user.created_at}
        <div><dt class="text-caption text-fg-muted">Member since</dt><dd class="text-body">{longDate(session.user.created_at)}</dd></div>
      {/if}
    </dl>
    <Button variant="outline" onclick={signOut} isLoading={busy} disabled={busy}>Sign out</Button>
  {:else}
    <Skeleton class="h-40 w-full rounded-xl" />
  {/if}
</main>
