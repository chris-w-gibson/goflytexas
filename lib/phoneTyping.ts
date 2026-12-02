/**
 * A US phone number as it is being typed: `(817) 555-0142`, the one shape every
 * page and email prints (Jim 2026-12-02). Pure, so the box and its test agree.
 *
 * A leading 1 is the country code (no US area code starts with 1) and is
 * dropped; anything past ten digits is dropped too. The closing bracket and the
 * dash arrive with the digit after them, so a backspace always removes a digit
 * and never gets stuck on punctuation.
 */
export function formatPhoneTyping(raw: string | null | undefined): string {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.startsWith('1')) digits = digits.slice(1);
  digits = digits.slice(0, 10);
  if (digits.length === 0) return '';
  if (digits.length <= 3) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** What a finished box holds; for an input's `pattern`. */
export const PHONE_TYPED_PATTERN = '\\(\\d{3}\\) \\d{3}-\\d{4}';
export const PHONE_TYPED_RE = /^\(\d{3}\) \d{3}-\d{4}$/;
export const PHONE_PLACEHOLDER = '(940) 905-3090';
