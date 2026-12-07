/**
 * What the On call pages say after a button (Jim 2026-12-02: he entered the
 * on-call numbers, came back, and thought they had not saved). Every button on
 * the rotation page and the ring-order page comes back with one line: what was
 * saved, or that nothing was and why. Pure: the actions and the pages read it.
 *
 * The action comes back to its page with `?saved=<code>`; the page prints the
 * line for that code and nothing for a code it does not know.
 */

export type SavedNotice = { tone: 'ok' | 'bad'; text: string };

const NOTICES = {
  // The rotation (/admin/on-call)
  'rotation-added': { tone: 'ok', text: 'Saved. They are in the rotation, at the end of the list.' },
  'rotation-removed': { tone: 'ok', text: 'Saved. They are out of the rotation.' },
  'rotation-moved': { tone: 'ok', text: 'Saved. The order changed.' },
  'dayoff-added': { tone: 'ok', text: 'Saved. The days off are on the list.' },
  'dayoff-removed': { tone: 'ok', text: 'Saved. Those days off were removed.' },
  'no-person': { tone: 'bad', text: 'Not saved. Pick a person first.' },
  'no-days': { tone: 'bad', text: 'Not saved. Pick the first day off (and the last, if it is more than one day).' },
  // The ring order (/admin/on-call/ring-order)
  'week-saved': { tone: 'ok', text: 'Saved. The usual week is stored.' },
  'day-saved': { tone: 'ok', text: 'Saved. That day has its own order.' },
  'day-cleared': { tone: 'ok', text: 'Saved. That day follows the usual week again.' },
  'phone-on': { tone: 'ok', text: 'Saved. That phone is switched on.' },
  'phone-off': { tone: 'ok', text: 'Saved. That phone is switched off.' },
  'phone-removed': { tone: 'ok', text: 'Saved. That phone was removed from the list.' },
  'no-day': { tone: 'bad', text: 'Not saved. That was not a day.' },
  'no-confirm': { tone: 'bad', text: 'Not saved. Tick the box beside Remove first.' },
} as const satisfies Record<string, SavedNotice>;

export type SavedCode = keyof typeof NOTICES;

/** The line for what came back in the address, or null for nothing or an unknown code. */
export function savedNotice(v: string | string[] | undefined): SavedNotice | null {
  const code = Array.isArray(v) ? v[0] : v;
  return code && Object.prototype.hasOwnProperty.call(NOTICES, code) ? NOTICES[code as SavedCode] : null;
}

/** The address an action goes back to. */
export function savedHref(page: string, code: SavedCode): string {
  return `${page}?saved=${code}`;
}

export const SAVED_CODES = Object.keys(NOTICES) as SavedCode[];
