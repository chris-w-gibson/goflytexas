/**
 * Media library rules: what may be uploaded, where it is stored, how it is
 * described. Pure — shared by the upload routes, the page and the uploader.
 */

export type MediaKind = 'photo' | 'video';

export const MAX_PHOTO_BYTES = 30 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 750 * 1024 * 1024;
export const NOTE_MAX = 500;

const TYPES: Record<string, { kind: MediaKind; ext: string }> = {
  'image/jpeg': { kind: 'photo', ext: 'jpg' },
  'image/png': { kind: 'photo', ext: 'png' },
  'image/webp': { kind: 'photo', ext: 'webp' },
  'image/gif': { kind: 'photo', ext: 'gif' },
  'image/heic': { kind: 'photo', ext: 'heic' },
  'image/heif': { kind: 'photo', ext: 'heif' },
  'video/mp4': { kind: 'video', ext: 'mp4' },
  'video/quicktime': { kind: 'video', ext: 'mov' },
  'video/webm': { kind: 'video', ext: 'webm' },
};

/** Some phones hand over a file with no type; fall back to the file name. */
const BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};

export const ACCEPT = 'image/*,video/*,.heic,.heif';

export function extensionOf(filename: string): string {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(filename.trim());
  return m ? m[1].toLowerCase() : '';
}

/** The type we store, from the browser's type or, failing that, the file name. */
export function mediaType(mime: string | null | undefined, filename: string): string | null {
  const given = (mime ?? '').split(';')[0].trim().toLowerCase();
  if (TYPES[given]) return given;
  return BY_EXT[extensionOf(filename)] ?? null;
}

export function kindOf(mime: string): MediaKind | null {
  return TYPES[mime]?.kind ?? null;
}

export type UploadCheck =
  | { ok: true; kind: MediaKind; mime: string; ext: string }
  | { ok: false; error: string };

/** Whether a file may go in the library, with the words shown when it may not. */
export function checkUpload(file: { name: string; type?: string | null; size: number }): UploadCheck {
  const mime = mediaType(file.type, file.name);
  if (!mime) return { ok: false, error: `${file.name}: only photos and videos go here.` };
  const { kind, ext } = TYPES[mime];
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, error: `${file.name}: the file is empty.` };
  const limit = kind === 'photo' ? MAX_PHOTO_BYTES : MAX_VIDEO_BYTES;
  if (file.size > limit) {
    return { ok: false, error: `${file.name}: ${formatBytes(file.size)} is over the ${formatBytes(limit)} limit for a ${kind}.` };
  }
  return { ok: true, kind, mime, ext };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v);
}

/** `media/2026/11/<id>.jpg` — the id is ours, so a key can be checked before it is signed. */
export function storageKey(id: string, ext: string, now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `media/${y}/${m}/${id}.${ext}`;
}

export function thumbKey(key: string): string {
  return key.replace(/\.[a-z0-9]+$/, '') + '.thumb.jpg';
}

const KEY = /^media\/\d{4}\/\d{2}\/([0-9a-f-]{36})\.(?:thumb\.jpg|[a-z0-9]{1,5})$/;

/** Only a key our own sign route can have issued, for this item. */
export function isKeyFor(id: string, key: unknown): key is string {
  if (typeof key !== 'string') return false;
  const m = KEY.exec(key);
  return !!m && m[1] === id;
}

/** A name safe to hand back in a download header; the original is kept for display. */
export function safeFilename(name: string): string {
  const base = name.replace(/[\\/]/g, ' ').replace(/[^\w.\- ()]/g, '').replace(/\s+/g, ' ').trim();
  return (base || 'file').slice(0, 120);
}

export function cleanNote(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
  return t || null;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/** "0:42", "12:05" for a video tile. */
export function formatDuration(sec: number | null | undefined): string | null {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return null;
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export type MediaFilter = 'all' | 'photo' | 'video' | 'cleared' | 'to-post' | 'posted';

/**
 * `cleared` is the "Ready to post" list, `to-post` the part of it nobody has posted yet,
 * `posted` what has gone out. An old "waiting for sign-off" link opens everything.
 */
export function parseFilter(v: string | string[] | undefined): MediaFilter {
  const s = Array.isArray(v) ? v[0] : v;
  return s === 'photo' || s === 'video' || s === 'cleared' || s === 'to-post' || s === 'posted' ? s : 'all';
}

/**
 * The "ready to post" mark (Jim 2026-12-01). Everything in Media is understood
 * to be for the school's social pages, so there is no consent tick and no admin
 * sign-off any more: anyone signed in ticks an item ready, or takes the tick
 * off, and the mark keeps who set it. It lives in the columns the 11/29
 * sign-off used (`cleared_to_post`, `cleared_at`, `cleared_by_name`). A mark a
 * person set always has its date; the 54 rows that carried the first version's
 * upload tick ("OK to post publicly", no date, no name) read as ready until
 * migration 0023 took the mark off them (Jim 2026-12-17: "we need to clear out
 * these other ones, all the old ones"). The two "we want to post this"
 * columns are no longer written and are emptied by the next save.
 */
export type PostMarks = {
  clearedToPost: boolean;
  clearedAt: Date | null;
  clearedByName: string | null;
  postRequestedAt: Date | null;
  postRequestedByName: string | null;
};

export const NO_POST_MARKS: PostMarks = {
  clearedToPost: false,
  clearedAt: null,
  clearedByName: null,
  postRequestedAt: null,
  postRequestedByName: null,
};

/** The tick a form carried. An unticked box sends nothing, so it comes with a hidden `has_ready` field. */
export function readyFromForm(get: (name: string) => unknown): boolean | undefined {
  return get('has_ready') === '1' ? get('ready') === 'on' : undefined;
}

/** The marks after a save. `ready` undefined = the tick was not on the form, so nothing changes. */
export function readyMarks(current: PostMarks, byName: string, ready: boolean | undefined, now: Date): PostMarks {
  if (ready === undefined || ready === current.clearedToPost) return current;
  return ready ? { ...NO_POST_MARKS, clearedToPost: true, clearedAt: now, clearedByName: byName } : { ...NO_POST_MARKS };
}

/**
 * What the mark is called, everywhere it is printed (Jim 2026-12-17: "is made ready to post
 * on social media … something that's a real clear indication"). "Ready to post" alone left
 * it open what it was ready for.
 */
export const READY_LABEL = 'Ready to post on social media';

/** The line under a tile's details. */
export function readyWords(m: Pick<PostMarks, 'clearedToPost' | 'clearedByName'>): string {
  if (!m.clearedToPost) return 'Not marked ready to post on social media.';
  return m.clearedByName ? `${READY_LABEL}. Marked by ${m.clearedByName}.` : `${READY_LABEL}.`;
}

/**
 * The "posted" mark (Jim 2026-12-17: "I definitely want to get this out there"; Chris
 * 2026-12-18: a person posts, the app does not). Whoever puts a file on a social page marks
 * it, with where, so the next person sees what has gone out. It is separate from the ready
 * mark: posting a file does not take "ready" off it, and a file nobody marked ready can
 * still be marked posted if that is what happened.
 */
export const POST_PLACES = ['Instagram', 'Facebook'] as const;

export const READY_NOT_POSTED_LABEL = 'Ready, not posted yet';
export const POSTED_LABEL = 'Posted';

export type PostedMarks = {
  postedAt: Date | null;
  postedByName: string | null;
  postedWhere: string | null;
};

export const NOT_POSTED: PostedMarks = { postedAt: null, postedByName: null, postedWhere: null };

/** The places ticked on a form: only ones we offer, each once, in the order we list them. */
export function placesFromForm(ticked: readonly unknown[]): string[] {
  return POST_PLACES.filter((p) => ticked.includes(p));
}

function joinPlaces(places: readonly string[]): string {
  if (places.length <= 1) return places[0] ?? '';
  return `${places.slice(0, -1).join(', ')} and ${places[places.length - 1]}`;
}

/** The marks for "I posted this". No place ticked is allowed: it went out somewhere we do not list. */
export function postedMarks(byName: string, places: readonly string[], now: Date): PostedMarks {
  return { postedAt: now, postedByName: byName, postedWhere: joinPlaces(placesFromForm(places)) || null };
}

/** The line a tile prints once a file is posted; null while it is not. */
export function postedWords(m: PostedMarks): string | null {
  if (!m.postedAt) return null;
  const day = m.postedAt.toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' });
  const where = m.postedWhere ? ` on ${m.postedWhere}` : '';
  const who = m.postedByName ? ` by ${m.postedByName}` : '';
  return `Posted${where}, ${day}${who}.`;
}

/** The short mark on the picture. */
export function postedBadge(m: PostedMarks): string | null {
  if (!m.postedAt) return null;
  return m.postedWhere ? `Posted · ${m.postedWhere}` : 'Posted';
}
