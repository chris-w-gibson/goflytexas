'use client';

import { useEffect } from 'react';

export const SEEN_EVENT = 'gft:suggestions-seen';

/** Tells the hub the new replies on this page have been shown, then lets the tab drop its number. */
export function SeenStamp({ ids }: { ids: string[] }) {
  const key = ids.join(',');
  useEffect(() => {
    if (!key) return;
    fetch('/admin/suggestions/seen', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: key.split(',') }),
    })
      .then(() => window.dispatchEvent(new Event(SEEN_EVENT)))
      .catch(() => {});
  }, [key]);
  return null;
}
