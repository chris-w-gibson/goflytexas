import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/**
 * The leads list is the Dashboard now (Jim 2026-12-17). Old links and bookmarks to
 * `/admin/leads?…` land on the same list with the same filters. The lead sheet, + Add lead
 * and the CSV keep their addresses under `/admin/leads/`.
 */
export default function LeadsMoved({ searchParams }: { searchParams?: Record<string, string | string[] | undefined> }) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(searchParams ?? {})) {
    for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) qs.append(k, one);
  }
  const s = qs.toString();
  redirect(s ? `/admin?${s}` : '/admin');
}
