<!-- Wraps every page: the top menu, then the page itself. -->
<script>
  import '../app.css';
  import { page } from '$app/state';
  import { Button } from '@pocket-id/ui/button';
  import { Toaster } from '@pocket-id/ui/sonner';
  import { session, loadSession } from '#lib/session.svelte.js';
  import UserIcon from '~icons/solar/user-circle-linear';

  let { children } = $props();

  const LINKS = [
    { href: '/saved', label: 'Saved' },
    { href: '/trips', label: 'Trips' },
    { href: '/inbox', label: 'Inbox' },
    { href: '/host', label: 'Host' },
  ];

  loadSession();

  // The Host link only shows for host accounts.
  const links = $derived(LINKS.filter(l => l.href !== '/host' || session.user?.is_host));
  const here = href => page.url.pathname.startsWith(href);
</script>

<header class="border-border bg-canvas/90 sticky top-0 z-(--z-nav) border-b backdrop-blur">
  <nav class="mx-auto flex h-16 max-w-6xl items-center gap-1 px-5">
    <a href="/" class="font-display text-display-s me-4">StayFinder</a>
    {#if session.user}
      {#each links as link (link.href)}
        <Button href={link.href} variant="ghost" size="sm" class={here(link.href) ? 'bg-fill-selected' : ''}>
          {link.label}
        </Button>
      {/each}
    {/if}
    <span class="ms-auto"></span>
    {#if session.user}
      <Button href="/account" variant="ghost" size="sm" class={here('/account') ? 'bg-fill-selected' : ''}>
        <UserIcon /> {session.user.display_name}
      </Button>
    {:else if session.user === null}
      <Button href="/login" variant="ghost" size="sm">Log in</Button>
      <Button href="/signup" size="sm">Sign up</Button>
    {/if}
  </nav>
</header>

{@render children()}

<Toaster />
