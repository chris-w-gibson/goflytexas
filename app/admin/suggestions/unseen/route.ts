import { NextResponse } from 'next/server';
import { getSessionFromCookies } from '@/lib/auth';
import { unseenReplyCount } from '@/lib/suggestions/store';

/** How many replies are new to the person signed in: the number on the Suggestions tab. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getSessionFromCookies();
  const count = session ? await unseenReplyCount(session.uid).catch(() => 0) : 0;
  return NextResponse.json({ count }, { headers: { 'Cache-Control': 'no-store' } });
}
