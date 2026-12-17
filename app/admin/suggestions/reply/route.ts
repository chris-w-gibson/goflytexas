import { randomUUID } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getSessionFromCookies } from '@/lib/auth';
import { sendSuggestionReplyNotice } from '@/lib/email';
import { isUuid } from '@/lib/media/rules';
import { mediaStorage, putStored } from '@/lib/media/storage';
import { checkPicture, checkReply, pictureKey } from '@/lib/suggestions/rules';
import { addReply, closeSuggestion, getSuggestion, markSeen } from '@/lib/suggestions/store';

/**
 * A reply on a suggestion, with one optional picture (Chris 2026-12-16: answer in the app,
 * like EnviroLink). Anyone signed in replies; an admin may mark it done with the same press.
 * A route and not a server action for the same reason as the suggestion itself: a server
 * action stops at 1 MB and a phone photo is several.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = await getSessionFromCookies();
  if (!session) return NextResponse.json({ error: 'Sign in to reply.' }, { status: 401 });

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'That did not come through. Try it again.' }, { status: 400 });
  const suggestionId = form.get('id');
  const suggestion = isUuid(suggestionId) ? await getSuggestion(suggestionId) : undefined;
  if (!suggestion) return NextResponse.json({ error: 'That suggestion is no longer there.' }, { status: 404 });
  const done = form.get('done') === '1';
  if (done && session.role !== 'admin') {
    return NextResponse.json({ error: 'Only an admin marks a suggestion done.' }, { status: 403 });
  }

  const file = form.get('picture');
  const hasPicture = file instanceof File && file.size > 0;
  const typed = typeof form.get('body') === 'string' ? String(form.get('body')).trim() : '';
  const by = session.name || session.email;
  // "Mark done" with nothing typed and no picture only closes it.
  const justClose = done && !typed && !hasPicture;

  let replied = false;
  if (!justClose) {
    const text = checkReply(typed, hasPicture);
    if (!text.ok) return NextResponse.json({ error: text.error }, { status: 400 });
    const id = randomUUID();
    let key: string | null = null;
    let type: string | null = null;
    if (hasPicture) {
      const check = checkPicture({ name: file.name, type: file.type, size: file.size });
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
      const storage = mediaStorage();
      if (!storage) {
        return NextResponse.json({ error: 'Pictures cannot be stored yet. Send it without the picture.' }, { status: 503 });
      }
      key = pictureKey(id, check.ext, new Date());
      type = check.mime;
      try {
        await putStored(storage, key, Buffer.from(await file.arrayBuffer()), check.mime);
      } catch (err) {
        console.error('suggestions: reply picture not stored', err);
        return NextResponse.json({ error: 'The picture did not upload. Try it again, or send it without.' }, { status: 502 });
      }
    }
    await addReply({
      id,
      suggestionId: suggestion.id,
      authorId: session.uid,
      authorName: by,
      body: text.body,
      pictureKey: key,
      pictureType: type,
    });
    replied = true;
    // The reply is saved; a notice that fails must not tell the person it was lost.
    await sendSuggestionReplyNotice({
      kind: suggestion.kind,
      suggestionBody: suggestion.body,
      suggestionAuthor: suggestion.authorName,
      replyBody: text.body,
      replyAuthor: by,
      replierEmail: session.email,
      hasPicture: key !== null,
      done,
    }).catch((err) => console.error('suggestions: reply notice not sent', err));
  }
  if (done) await closeSuggestion(suggestion.id, by);
  // Whoever sent it and is now answering has plainly read what is there.
  if (suggestion.authorId === session.uid) await markSeen(session.uid, [suggestion.id]);

  revalidatePath('/admin/suggestions');
  return NextResponse.json({ ok: true, replied, done });
}
