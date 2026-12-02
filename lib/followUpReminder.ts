import { CENTRAL } from './centralTime';

/**
 * A reminder to follow a lead up (Jim 2026-12-02: "a follow up tool if the
 * customer says something like: can you call me back tomorrow afternoon, next
 * week, next month… just like the iPhone follow up"). The person picks one on
 * the page "I've reached out" opens; when the time comes the lead is emailed to
 * whoever holds it. Every time here is a Central wall-clock time: the people
 * and the customers are in Texas and the server's clock is UTC.
 *
 * Pure: the page, the save and the tests all read the same rules.
 */

export const MORNING_HOUR = 9;
export const AFTERNOON_HOUR = 14;
/** "Later today" is this far ahead, and is only offered while it still lands before the evening. */
export const LATER_TODAY_HOURS = 3;
export const LATER_TODAY_LAST_HOUR = 19;
/** A picked time further out than this is a typo, not a plan. */
export const REMIND_MAX_DAYS = 400;
/** The sweep runs hourly; a reminder goes out on the run before its time, never after it. */
export const REMIND_LOOKAHEAD_MINUTES = 60;

export type RemindChoiceId = 'later' | 'tomorrow_am' | 'tomorrow_pm' | 'next_week' | 'next_month';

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
 * The instant a Central wall-clock reading names. Day and month overflow the
 * way `Date.UTC` lets them (day 32 is the 1st of the next month), which is how
 * "tomorrow" and "in seven days" are written below.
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

export type RemindChoice = { id: RemindChoiceId; label: string; at: Date };

/** The ready-made times offered right now, each with the instant it means. */
export function remindChoices(now: Date): RemindChoice[] {
  const w = centralWall(now);
  const out: RemindChoice[] = [];
  if (w.hh + LATER_TODAY_HOURS <= LATER_TODAY_LAST_HOUR) {
    out.push({ id: 'later', label: 'Later today', at: new Date(now.getTime() + LATER_TODAY_HOURS * 3_600_000) });
  }
  const day = (plus: number, hh: number) => centralInstant({ y: w.y, m: w.m, d: w.d + plus, hh, mm: 0 });
  out.push({ id: 'tomorrow_am', label: 'Tomorrow morning', at: day(1, MORNING_HOUR) });
  out.push({ id: 'tomorrow_pm', label: 'Tomorrow afternoon', at: day(1, AFTERNOON_HOUR) });
  out.push({ id: 'next_week', label: 'Next week', at: day(7, MORNING_HOUR) });
  // The same day next month; the 31st of a month with no 31st is its last day.
  const ny = w.m === 12 ? w.y + 1 : w.y;
  const nm = w.m === 12 ? 1 : w.m + 1;
  out.push({
    id: 'next_month',
    label: 'Next month',
    at: centralInstant({ y: ny, m: nm, d: Math.min(w.d, daysInMonth(ny, nm)), hh: MORNING_HOUR, mm: 0 }),
  });
  return out;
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
 * What the form asked for. `choice` is the radio ("none", "clear", "pick" or a
 * ready-made one); a day and time typed into the box counts as "pick" when no
 * ready-made time was chosen, so filling the box is enough.
 */
export function remindPlan(choice: string, picked: string | null | undefined, now: Date): RemindPlan {
  if (choice === 'clear') return { kind: 'clear' };
  const ready = remindChoices(now).find((c) => c.id === choice);
  if (ready) return { kind: 'set', at: ready.at };
  const typed = (picked ?? '').trim();
  if (choice === 'pick' || (typed && (choice === 'none' || choice === ''))) {
    const at = pickedInstant(typed);
    if (!at) return { kind: 'bad' };
    const ahead = at.getTime() - now.getTime();
    if (ahead <= 0 || ahead > REMIND_MAX_DAYS * 86_400_000) return { kind: 'bad' };
    return { kind: 'set', at };
  }
  return { kind: 'keep' };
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
