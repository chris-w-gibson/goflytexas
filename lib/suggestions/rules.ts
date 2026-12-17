/**
 * Suggestions and bug reports: what may be sent and where a picture is kept.
 * Pure — shared by the submit route, the page and the form.
 */

export type SuggestionKind = 'suggestion' | 'bug';

export const BODY_MAX = 2000;
export const MAX_PICTURE_BYTES = 12 * 1024 * 1024;
export const PICTURE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,.heic,.heif';

export const KIND_LABEL: Record<SuggestionKind, string> = { suggestion: 'Suggestion', bug: 'Bug' };

export function parseKind(v: unknown): SuggestionKind | null {
  return v === 'suggestion' || v === 'bug' ? v : null;
}

/** The text as stored, or the words to show when it cannot be taken. */
export function checkBody(v: unknown): { ok: true; body: string } | { ok: false; error: string } {
  const body = typeof v === 'string' ? v.trim() : '';
  if (body.length < 3) return { ok: false, error: 'Write what you want changed, or what went wrong.' };
  if (body.length > BODY_MAX) return { ok: false, error: `That is over ${BODY_MAX} characters. Shorten it a little.` };
  return { ok: true, body };
}

const PICTURE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
};
const BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
};

export type PictureCheck = { ok: true; mime: string; ext: string } | { ok: false; error: string };

/** Some phones hand over a picture with no type, so the file name is the fallback. */
export function checkPicture(file: { name: string; type?: string | null; size: number }): PictureCheck {
  const given = (file.type ?? '').split(';')[0].trim().toLowerCase();
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(file.name.trim())?.[1].toLowerCase() ?? '';
  const mime = PICTURE_TYPES[given] ? given : BY_EXT[ext];
  if (!mime) return { ok: false, error: 'The picture has to be a photo or a screenshot.' };
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, error: 'That picture is empty.' };
  if (file.size > MAX_PICTURE_BYTES) return { ok: false, error: 'That picture is over 12 MB. Send a smaller one.' };
  return { ok: true, mime, ext: PICTURE_TYPES[mime] };
}

/** `suggestions/2026/11/<id>.jpg`: the id is ours, never a name from the browser. */
export function pictureKey(id: string, ext: string, now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `suggestions/${y}/${m}/${id}.${ext}`;
}

/** A browser can draw these; a HEIC is offered as a link instead. */
export function drawsInBrowser(mime: string | null | undefined): boolean {
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp' || mime === 'image/gif';
}

export type SuggestionView = 'open' | 'all';

export function parseView(v: string | string[] | undefined): SuggestionView {
  return v === 'all' ? 'all' : 'open';
}

// ---- The conversation on a suggestion (0021) ------------------------------------------------

export const REPLY_BODY_MAX = 2000;

/** A reply is words, a picture, or both. */
export function checkReply(v: unknown, hasPicture: boolean): { ok: true; body: string } | { ok: false; error: string } {
  const body = typeof v === 'string' ? v.trim() : '';
  if (!body && !hasPicture) return { ok: false, error: 'Write a reply, or add a picture.' };
  if (body.length > REPLY_BODY_MAX) return { ok: false, error: `That is over ${REPLY_BODY_MAX} characters. Shorten it a little.` };
  return { ok: true, body };
}

/**
 * The replies that are new to the person looking: only on a suggestion they sent, written
 * by someone else, after they last looked at the page. Nobody else has "new" replies; the
 * people who look after the hub are told by email (`replyNoticeRecipients`).
 */
export function unseenReplies<T extends { authorId: string | null; createdAt: Date }>(
  suggestion: { authorId: string | null; authorSeenAt: Date | null },
  replies: readonly T[],
  viewerId: string | null,
): T[] {
  if (!viewerId || suggestion.authorId !== viewerId) return [];
  const seen = suggestion.authorSeenAt?.getTime() ?? null;
  return replies.filter((r) => r.authorId !== viewerId && (seen === null || r.createdAt.getTime() > seen));
}

/** "Open" also keeps a done one on the list while it has an answer its sender has not read. */
export function showsIn(view: SuggestionView, status: 'open' | 'done', unseen: number): boolean {
  return view === 'all' || status === 'open' || unseen > 0;
}

/**
 * Who a reply is mailed to: the people who look after the hub, never the one who wrote it.
 * The person who sent the suggestion is told in the app (the mark on the Suggestions tab),
 * not by email: the hub has one address per person, and not everyone wants hub mail there.
 */
export function replyNoticeRecipients(keepers: readonly string[], replierEmail: string | null | undefined): string[] {
  const me = (replierEmail ?? '').trim().toLowerCase();
  return keepers.filter((k) => k.trim().toLowerCase() !== me);
}
