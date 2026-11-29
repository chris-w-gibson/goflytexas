import { CONTACT } from './constants';

/**
 * The facts the privacy policy and the terms share. The texting registration
 * (A2P 10DLC) is reviewed against these two pages: the reviewer looks for the
 * business name, a way to reach us, and the text-message lines below, word for
 * word in spirit. `lib/__tests__/legalPages.test.ts` fails if one goes missing.
 */
export const LEGAL = {
  /** The name on the pages. Must match the name the texting registration is filed under. */
  businessName: 'GoFlyTexas',
  /** The day this wording took effect. Change it whenever the wording changes. */
  effective: 'November 28, 2026',
  site: 'https://www.goflytexas.com',
  address: `${CONTACT.street}, ${CONTACT.city}, ${CONTACT.state} ${CONTACT.zip}`,
  phone: CONTACT.phoneDisplay,
  phoneHref: CONTACT.phoneHref,
  email: CONTACT.email,
} as const;

/** Lines the carriers require, kept in one place so both pages say the same thing. */
export const SMS = {
  noSharing:
    'We do not sell, rent or share your mobile number, or your consent to receive text messages, with third parties or affiliates for their marketing or promotional purposes.',
  frequency: 'Message frequency varies with your enquiry or booking.',
  rates: 'Message and data rates may apply.',
  stop: 'Reply STOP to any message to stop receiving texts from us.',
  help: `Reply HELP for help, or reach us at ${CONTACT.phoneDisplay} or ${CONTACT.email}.`,
  carriers: 'Mobile carriers are not liable for delayed or undelivered messages.',
  notCondition: 'Agreeing to receive texts is not a condition of buying anything from us.',
} as const;
