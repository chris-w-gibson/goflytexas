/**
 * A US phone number as it is being typed: `817-555-0142`, the shape the lead
 * forms store and the admin pages print. Pure, so the box and its test agree.
 *
 * A leading 1 is the country code (no US area code starts with 1) and is
 * dropped; anything past ten digits is dropped too.
 */
export function formatPhoneTyping(raw: string | null | undefined): string {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.startsWith('1')) digits = digits.slice(1);
  digits = digits.slice(0, 10);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}
