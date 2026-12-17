import { CENTRAL } from './centralTime';

/**
 * A reminder to follow a lead up (Jim 2026-12-02: "a follow up tool if the
 * customer says something like: can you call me back tomorrow afternoon, next
 * week, next month… just like the iPhone follow up"). The person picks the day
 * and the time on the page "I've reached out" opens; when the time comes the
 * lead is emailed to whoever holds it. Every time here is a Central wall-clock
 * time: the people and the customers are in Texas and the server's clock is UTC.
 *
 * Jim later that day: "why don't we just make it one option and they pick the
 * date and time". The ready-made times (later today, tomorrow morning, next
 * week…) are gone; there is one box.
 *
 * Pure: the page, the save and the tests all read the same rules.
 */

/** A picked time further out than this is a typo, not a plan. */
export const REMIND_MAX_DAYS = 400;
/** The sweep runs hourly; a reminder goes out on the run before its time, never after it. */
export const REMIND_LOOKAHEAD_MINUTES = 60;

type Wall = { y: number; m: number; d: number; hh: number; mm: number };

/** The Central wall-clock reading of an instant. */
export function centralWall(at: Date): Wall {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CENTRAL,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: n('year'), m: n('month'), d: n('day'), hh: n('hour'), mm: n('minute') };
}

/**
 * The instant a Central wall-clock reading names.
 */
export function centralInstant(w: Wall): Date {
  const asUtc = Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm);
  const offset = (t: number) => {
    const c = centralWall(new Date(t));
    return Date.UTC(c.y, c.m - 1, c.d, c.hh, c.mm) - t;
  };
  // Two passes: the offset at the guess, then at the corrected time, so a time
  // on the far side of a daylight-saving change still lands on the hour asked for.
  const first = asUtc - offset(asUtc);
  return new Date(asUtc - offset(first));
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "Thu, Dec 3, 2:00 PM", Central. */
export function remindWords(at: Date | string): string {
  return new Date(at).toLocaleString('en-US', {
    timeZone: CENTRAL,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** What a `datetime-local` box holds ("2026-12-04T14:30"), read as Central. Null when it is not one. */
export function pickedInstant(picked: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec((picked ?? '').trim());
  if (!m) return null;
  const [y, mo, d, hh, mm] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo) || hh > 23 || mm > 59) return null;
  return centralInstant({ y, m: mo, d, hh, mm });
}

/** The value a `datetime-local` box needs to show an instant, in Central. */
export function pickedValue(at: Date): string {
  const w = centralWall(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${w.y}-${p(w.m)}-${p(w.d)}T${p(w.hh)}:${p(w.mm)}`;
}

export type RemindPlan =
  /** Nothing was asked for: leave whatever is set alone. */
  | { kind: 'keep' }
  | { kind: 'clear' }
  | { kind: 'set'; at: Date }
  /** A picked time that is in the past, too far out, or not a time. Nothing is set. */
  | { kind: 'bad' };

/**
 * What the form asked for. A day and time in the box sets (or moves) the
 * reminder; the "clear" tick removes the one that is set; an empty box and no
 * tick leaves whatever is set alone. A time in the box wins over the tick.
 */
export function remindPlan(picked: string | null | undefined, clear: boolean, now: Date): RemindPlan {
  const typed = (picked ?? '').trim();
  if (typed) {
    const at = pickedInstant(typed);
    if (!at) return { kind: 'bad' };
    const ahead = at.getTime() - now.getTime();
    if (ahead <= 0 || ahead > REMIND_MAX_DAYS * 86_400_000) return { kind: 'bad' };
    return { kind: 'set', at };
  }
  return clear ? { kind: 'clear' } : { kind: 'keep' };
}

/**
 * What to store once a touch has been logged. A reminder whose time has come is
 * answered by the touch itself, so it is cleared unless a new one was asked for;
 * one still ahead is kept.
 */
export function followUpAfterTouch(
  current: Date | string | null | undefined,
  plan: RemindPlan,
  now: Date,
): { change: false } | { change: true; at: Date | null } {
  if (plan.kind === 'set') return { change: true, at: plan.at };
  if (plan.kind === 'clear') return current ? { change: true, at: null } : { change: false };
  if (current && new Date(current).getTime() <= now.getTime()) return { change: true, at: null };
  return { change: false };
}

export type FollowUpState =
  | { kind: 'none' }
  | { kind: 'ahead'; words: string }
  | { kind: 'due'; words: string };

/** For the leads list and the lead sheet: nothing set, one coming up, or one whose time has come. */
export function followUpState(at: Date | string | null | undefined, now: Date): FollowUpState {
  if (!at) return { kind: 'none' };
  const when = new Date(at);
  return { kind: when.getTime() <= now.getTime() ? 'due' : 'ahead', words: remindWords(when) };
}

/** Is it time to send this one? True from one sweep before its time onward. */
export function reminderIsDue(at: Date | string, now: Date, lookaheadMinutes = REMIND_LOOKAHEAD_MINUTES): boolean {
  return new Date(at).getTime() <= now.getTime() + lookaheadMinutes * 60_000;
}

/**
 * The reminder box on the lead sheet (Trent 2026-12-16, Suggestions: "Can we add in a
 * reminder for a follow up in this screen"). The same rules as the page the lead email opens,
 * without logging a touch: what was done, as a note for the lead and a line for the page.
 */
export type RemindDone = 'set' | 'moved' | 'cleared' | 'empty' | 'bad';

export function remindDone(plan: RemindPlan, current: Date | string | null | undefined): RemindDone {
  if (plan.kind === 'bad') return 'bad';
  if (plan.kind === 'set') return current ? 'moved' : 'set';
  if (plan.kind === 'clear' && current) return 'cleared';
  return 'empty';
}

/** The line on the lead for a reminder set, moved or cleared; null when nothing changed. */
export function remindNote(done: RemindDone, at: Date | null): string | null {
  if ((done === 'set' || done === 'moved') && at) return `Follow-up reminder: ${remindWords(at)}`;
  if (done === 'cleared') return 'Follow-up reminder cleared.';
  return null;
}

/** What the lead sheet says after the box is used (`?remind=`). */
export function remindDoneWords(code: string | undefined, at: Date | string | null | undefined): { tone: 'ok' | 'bad'; text: string } | null {
  switch (code) {
    case 'set':
    case 'moved':
      return at
        ? { tone: 'ok', text: `Saved. The reminder is set for ${remindWords(at)}.` }
        : null;
    case 'cleared':
      return { tone: 'ok', text: 'Saved. The reminder is cleared.' };
    case 'empty':
      return { tone: 'bad', text: 'No reminder was set: pick a day and a time first.' };
    case 'bad':
      return { tone: 'bad', text: 'No reminder was set: the day and time picked had already passed, or is too far out. Pick it again.' };
    default:
      return null;
  }
}
