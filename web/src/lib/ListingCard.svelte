<!-- One search result. Clicking it opens the stay page, /stays/<id>. -->
<script>
  import { Badge } from '@pocket-id/ui/badge';
  import Photo from './Photo.svelte';
  import { money, plural } from './format.js';
  import StarIcon from '~icons/solar/star-bold';

  let { listing: l } = $props();
</script>

<a href="/stays/{l._id}" class="group flex flex-col gap-2.5">
  <div class="relative overflow-hidden rounded-lg">
    <Photo src={l.photo} seed={l._id} label={l.city} class="aspect-[4/3] w-full transition-transform duration-300 group-hover:scale-[1.03]" />
    {#if l.superhost}
      <Badge class="bg-surface-raised absolute start-2.5 top-2.5 border-transparent shadow-sm">Superhost</Badge>
    {/if}
  </div>
  <div class="flex items-start justify-between gap-3">
    <h2 class="text-heading line-clamp-1">{[l.neighborhood, l.city].filter(Boolean).join(', ')}</h2>
    {#if l.rating != null}
      <span class="text-control flex shrink-0 items-center gap-1"><StarIcon class="size-3.5" /> {(l.rating / 20).toFixed(1)}</span>
    {/if}
  </div>
  <div class="text-control text-fg-muted -mt-2 flex flex-col">
    <span class="line-clamp-1">{l.name}</span>
    <span>{l.room_type} · sleeps {l.accommodates}{l.beds != null ? ` · ${plural(l.beds, 'bed')}` : ''}</span>
    <span>{l.reviews ? plural(l.reviews, 'review') : 'No reviews yet'}</span>
  </div>
  <p class="text-body"><span class="font-semibold">{money(l.price, l.currency)}</span> <span class="text-fg-muted">night</span></p>
</a>
