import { NextResponse, type NextRequest } from 'next/server';
import { getSessionFromCookies } from '@/lib/auth';
import { isUuid } from '@/lib/media/rules';
import { markSeen } from '@/lib/suggestions/store';

/**
 * The person signed in has the replies on these suggestions of theirs in front of them.
 * Sent by the page once it is on the screen, not stamped while the page is drawn: a page
 * the browser fetches ahead of a click would otherwise clear the mark unread.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = await getSessionFromCookies();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.filter((v): v is string => isUuid(v)).slice(0, 200) : [];
  // Only their own: `markSeen` matches on the author.
  await markSeen(session.uid, ids);
  return NextResponse.json({ ok: true });
}
