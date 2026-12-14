<!-- Log in: POST /api/auth/login. Afterwards goes back to the page named in ?next=
     (the stay page sends people here with ?next=/stays/<id>). -->
<script>
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { Button } from '@pocket-id/ui/button';
  import { Input } from '@pocket-id/ui/input';
  import { Label } from '@pocket-id/ui/label';
  import * as Alert from '@pocket-id/ui/alert';
  import { api } from '#lib/api.js';
  import { session } from '#lib/session.svelte.js';

  let email = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  // Only follow ?next= when it is a path on this site, never a link to somewhere else.
  const next = $derived.by(() => {
    const n = page.url.searchParams.get('next') || '';
    return n.startsWith('/') && !n.startsWith('//') ? n : '/';
  });

  // Already signed in? Nothing to do here.
  $effect(() => { if (session.user && !busy) goto(next, { replaceState: true }); });

  async function submit(e) {
    e.preventDefault();
    error = '';
    busy = true;
    try {
      const { user } = await api('/api/auth/login', { method: 'POST', body: { email, password } });
      session.user = user;
      goto(next, { replaceState: true });
    } catch (err) {
      error = err.message;
      busy = false;
    }
  }
</script>

<svelte:head><title>Log in</title></svelte:head>

<main class="mx-auto max-w-md px-5 py-16">
  <h1 class="font-display text-display-s mb-2">Log in</h1>
  <p class="text-body text-fg-muted mb-8">Log in to book a stay and see your trips.</p>

  {#if error}
    <Alert.Root variant="destructive" class="mb-6">
      <Alert.Title>Couldn't log in</Alert.Title>
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}

  <form class="flex flex-col gap-4" onsubmit={submit}>
    <div class="flex flex-col gap-1.5">
      <Label for="email">Email</Label>
      <Input id="email" type="email" autocomplete="email" required bind:value={email} />
    </div>
    <div class="flex flex-col gap-1.5">
      <Label for="password">Password</Label>
      <Input id="password" type="password" autocomplete="current-password" required bind:value={password} />
    </div>
    <Button type="submit" class="w-full" isLoading={busy} disabled={busy}>Log in</Button>
  </form>

  <p class="text-body text-fg-muted mt-6">
    New here? <a href="/signup{page.url.search}" class="text-fg underline underline-offset-2">Create an account</a>
  </p>
</main>
