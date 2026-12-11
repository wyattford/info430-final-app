// Folders named [id=id] only match numbers, so /stays/abc shows "Page not found".
// The id stays text: listing ids are too big for JavaScript numbers to hold exactly.
import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
  id: param => (/^\d+$/.test(param) ? param : undefined),
});
