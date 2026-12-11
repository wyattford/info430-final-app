<!-- A button that opens a calendar. `value` is a date as text, like '2027-01-10' (what the API uses).
     Dates the calendar can't choose: before minValue, after maxValue, or where isDateDisabled says so.
     isDateUnavailable dates are crossed out (used for booked nights). -->
<script>
  import { parseDate } from '@internationalized/date';
  import { Button } from '@pocket-id/ui/button';
  import { Calendar } from '@pocket-id/ui/calendar';
  import * as Popover from '@pocket-id/ui/popover';
  import { longDate } from './format.js';

  let {
    label,
    value = $bindable(''),
    open = $bindable(false),
    minValue,
    maxValue,
    isDateDisabled,
    isDateUnavailable,
    disabled = false,
    onchange,
  } = $props();

  const date = $derived(value ? parseDate(value) : undefined);
</script>

<Popover.Root bind:open>
  <Popover.Trigger {disabled}>
    {#snippet child({ props })}
      <Button {...props} variant="ghost" class="h-auto w-full min-w-0 justify-start rounded-none px-3 py-2 text-start">
        <span class="flex flex-col items-start">
          <span class="text-micro text-fg-muted uppercase">{label}</span>
          <span class={value ? '' : 'text-fg-muted'}>{value ? longDate(value) : 'Add date'}</span>
        </span>
      </Button>
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="w-auto p-0" align="start">
    <Calendar
      type="single"
      value={date}
      placeholder={date ?? minValue}
      {minValue}
      {maxValue}
      {isDateDisabled}
      {isDateUnavailable}
      captionLayout="label"
      onValueChange={d => {
        value = d ? d.toString() : '';
        open = false;
        onchange?.(value);
      }}
    />
  </Popover.Content>
</Popover.Root>
