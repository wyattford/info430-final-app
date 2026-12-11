<!-- A listing photo. Some photo links in the data no longer work: those show a colored tile instead. -->
<script>
  let { src, seed = '', label = '', class: className = '' } = $props();
  let broken = $state(false);
  // The same listing always gets the same color.
  const hue = $derived([...String(seed)].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 360);
</script>

{#if src && !broken}
  <img {src} alt="" loading="lazy" class="bg-fill-skeleton object-cover {className}" onerror={() => (broken = true)} />
{:else}
  <div
    class="font-display text-display-s flex items-end p-4 text-white {className}"
    style="background: linear-gradient(135deg, hsl({hue} 55% 62%), hsl({(hue + 40) % 360} 55% 45%))"
  >
    {label}
  </div>
{/if}
