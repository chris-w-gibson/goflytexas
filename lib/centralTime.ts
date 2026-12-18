/**
 * Dates on the admin pages are read by people in Texas, and the pages render on
 * a server whose clock is UTC. A date formatted without a zone there shows the
 * next day for anything after 6 PM Central (7 PM in summer), so a lead that came
 * in Tuesday evening was listed under Wednesday. Every date an admin page prints
 * goes through here.
 */
export const CENTRAL = 'America/Chicago';

type When = Date | string | number;

/** "11/24/2026" */
export function centralDate(when: When): string {
  return new Date(when).toLocaleDateString('en-US', { timeZone: CENTRAL });
}

/**
 * "12/17" in the year we are in, "12/17/25" for another year: a date for a narrow table
 * column (Jim 2026-12-17: the four columns at the right of the leads table "can be shrunk").
 */
export function centralDateBrief(when: When, now: When = new Date()): string {
  const year = (d: When) => new Date(d).toLocaleDateString('en-US', { timeZone: CENTRAL, year: 'numeric' });
  return new Date(when).toLocaleDateString('en-US', {
    timeZone: CENTRAL,
    month: 'numeric',
    day: 'numeric',
    ...(year(when) === year(now) ? {} : { year: '2-digit' }),
  });
}

/** "11/24/2026, 6:22 PM" */
export function centralDateTime(when: When): string {
  return new Date(when).toLocaleString('en-US', {
    timeZone: CENTRAL,
    month: 'numeric',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "Nov 24, 6:22 PM" */
export function centralShort(when: When): string {
  return new Date(when).toLocaleString('en-US', {
    timeZone: CENTRAL,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "Nov 24, 2026" */
export function centralDay(when: When): string {
  return new Date(when).toLocaleDateString('en-US', {
    timeZone: CENTRAL,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
