/** Phone-number helpers for the voice agent. Pure; US numbers only. */

const ANONYMOUS = /^(anonymous|restricted|private|unknown|blocked|unavailable|withheld)$/i;

/** `+19409053090` from any common US formatting, else null. */
export function toE164(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s || ANONYMOUS.test(s)) return null;
  const digits = s.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  return null;
}

export function isAnonymousCaller(raw: string | null | undefined): boolean {
  return toE164(raw) === null;
}

/**
 * `940-905-3090`: the shape a lead's phone is STORED in and looked up by
 * (repeat-caller match, call dedupe). Never printed; see `formatPhoneDisplay`.
 */
export function leadPhoneKey(raw: string | null | undefined): string | null {
  const e = toE164(raw);
  if (!e) return null;
  const d = e.slice(2);
  return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

/**
 * `(940) 905-3090`: how a phone number is PRINTED, everywhere (Jim 2026-12-02:
 * "all phone number formats universal on everything… (XXX) XXX-XXXX"). Null
 * for what is not a ten-digit US number.
 */
export function formatPhoneDisplay(raw: string | null | undefined): string | null {
  const e = toE164(raw);
  if (!e) return null;
  const d = e.slice(2);
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** The printed shape, or the text as it was stored when it is not a US number, or a dash. */
export function showPhone(raw: string | null | undefined, none = ''): string {
  return formatPhoneDisplay(raw) ?? (raw?.trim() || none);
}

/** `+19409053090` for a `tel:` link; null when the number cannot be dialed. */
export function telHref(raw: string | null | undefined): string | null {
  const e = toE164(raw);
  return e ? `tel:${e}` : null;
}

export function lastFour(raw: string | null | undefined): string | null {
  const e = toE164(raw);
  return e ? e.slice(-4) : null;
}

const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/**
 * The number as it should be said: one digit at a time, in the usual three
 * groups: "nine four zero, nine zero five, three zero nine zero". Words, not
 * digits: given "9 4 0" the voice model regrouped them and said "nine forty,
 * nine oh five, thirty ninety" (Jim 11/25, "the way it says your #").
 */
export function formatSpoken(raw: string | null | undefined): string | null {
  const e = toE164(raw);
  if (!e) return null;
  const d = e.slice(2);
  const group = (s: string) => s.split('').map((c) => DIGIT_WORDS[Number(c)]).join(' ');
  return `${group(d.slice(0, 3))}, ${group(d.slice(3, 6))}, ${group(d.slice(6))}`;
}
