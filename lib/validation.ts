import { z } from 'zod';
import { leadPhoneKey } from './voice/phone';

const typedPhone = z
  .string()
  .trim()
  .transform((typed, ctx) => {
    const key = leadPhoneKey(typed);
    if (!key) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a ten-digit phone number' });
      return z.NEVER;
    }
    return key;
  });

export const leadInputSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().email('Invalid email').max(200),
  // Typed and shown as (XXX) XXX-XXXX (Jim 2026-12-02); any ten-digit US shape
  // is taken, and what is stored is the one key the phone pipeline looks leads
  // up by (`leadPhoneKey`, XXX-XXX-XXXX).
  phone: typedPhone,
  flightInterest: z.string().trim().max(60).optional().or(z.literal('')),
  preferredContact: z.enum(['email', 'phone']).optional(),
  message: z.string().trim().max(4000).optional().or(z.literal('')),
  // Honeypot: hidden on the form, never filled by people. Bots fill it.
  website: z.string().max(200).optional().or(z.literal('')),
});

/**
 * A lead someone types in on "+ Add lead". The form has always shown Phone without a
 * star (a walk-in may leave only an email), but the server used the website's rule and
 * answered an empty box with an error page. Here an empty phone is no phone; anything
 * typed must still be a ten-digit number.
 */
export const manualLeadInputSchema = leadInputSchema.extend({
  phone: z.preprocess(
    (v) => (v == null || (typeof v === 'string' && !v.trim()) ? undefined : v),
    typedPhone.optional(),
  ),
});

/** How to reach a typed lead: by phone only when there is one. */
export function manualPreferredContact(picked: 'email' | 'phone' | undefined, phone: string | undefined): 'email' | 'phone' {
  return phone ? picked ?? 'phone' : 'email';
}

export type LeadInput = z.infer<typeof leadInputSchema>;
