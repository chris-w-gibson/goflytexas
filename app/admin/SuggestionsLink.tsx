'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SEEN_EVENT } from './suggestions/SeenStamp';

/**
 * The Suggestions tab, with the number of replies that are new to the person signed in.
 * Asked for again on every page change: the layout itself is not drawn again when someone
 * moves between admin pages, so a number worked out there would go stale.
 */
export function SuggestionsLink() {
  const pathname = usePathname();
  const [count, setCount] = useState(0);
  useEffect(() => {
    let live = true;
    const ask = () =>
      fetch('/admin/suggestions/unseen', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((a: { count?: number } | null) => {
          if (live) setCount(typeof a?.count === 'number' ? a.count : 0);
        })
        .catch(() => {});
    ask();
    // The Suggestions page says when it has shown the new replies.
    window.addEventListener(SEEN_EVENT, ask);
    return () => {
      live = false;
      window.removeEventListener(SEEN_EVENT, ask);
    };
  }, [pathname]);
  return (
    <Link href="/admin/suggestions" className="hover:text-white whitespace-nowrap">
      Suggestions
      {count > 0 && (
        <span
          data-testid="suggestions-new"
          aria-label={`${count} new ${count === 1 ? 'reply' : 'replies'}`}
          className="ml-1.5 inline-block min-w-[1.25rem] rounded-full bg-amber-400 px-1.5 text-center text-xs font-bold text-navy-950"
        >
          {count}
        </span>
      )}
    </Link>
  );
}
