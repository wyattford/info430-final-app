<!-- Create an account: POST /api/auth/register. The server signs you in right away,
     then we go back to the page named in ?next= (or the home page). -->
<script>
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { Button } from '@pocket-id/ui/button';
  import { Input } from '@pocket-id/ui/input';
  import { Label } from '@pocket-id/ui/label';
  import * as Alert from '@pocket-id/ui/alert';
  import { api } from '#lib/api.js';
  import { session } from '#lib/session.svelte.js';

  let displayName = $state('');
  let email = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  const next = $derived.by(() => {
    const n = page.url.searchParams.get('next') || '';
    return n.startsWith('/') && !n.startsWith('//') ? n : '/';
  });

  $effect(() => { if (session.user && !busy) goto(next, { replaceState: true }); });

  async function submit(e) {
    e.preventDefault();
    error = '';
    if (password.length < 8) { error = 'Password must be at least 8 characters.'; return; }
    busy = true;
    try {
      const { user } = await api('/api/auth/register', {
        method: 'POST',
        body: { display_name: displayName, email, password },
      });
      session.user = user;
      goto(next, { replaceState: true });
    } catch (err) {
      error = err.message;
      busy = false;
    }
  }
</script>

<svelte:head><title>Create an account</title></svelte:head>

<main class="mx-auto max-w-md px-5 py-16">
  <h1 class="font-display text-display-s mb-2">Create an account</h1>
  <p class="text-body text-fg-muted mb-8">An account lets you book stays and keep your trips and saved places.</p>

  {#if error}
    <Alert.Root variant="destructive" class="mb-6">
      <Alert.Title>Couldn't create your account</Alert.Title>
      <Alert.Description>{error}</Alert.Description>
    </Alert.Root>
  {/if}

  <form class="flex flex-col gap-4" onsubmit={submit}>
    <div class="flex flex-col gap-1.5">
      <Label for="name">Your name</Label>
      <Input id="name" autocomplete="name" maxlength={80} required bind:value={displayName} />
    </div>
    <div class="flex flex-col gap-1.5">
      <Label for="email">Email</Label>
      <Input id="email" type="email" autocomplete="email" required bind:value={email} />
    </div>
    <div class="flex flex-col gap-1.5">
      <Label for="password">Password</Label>
      <Input id="password" type="password" autocomplete="new-password" minlength={8} required bind:value={password} />
      <p class="text-caption text-fg-muted">At least 8 characters.</p>
    </div>
    <Button type="submit" class="w-full" isLoading={busy} disabled={busy}>Sign up</Button>
  </form>

  <p class="text-body text-fg-muted mt-6">
    Already have an account? <a href="/login{page.url.search}" class="text-fg underline underline-offset-2">Log in</a>
  </p>
</main>
