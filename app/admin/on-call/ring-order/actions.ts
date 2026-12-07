'use server';

import { revalidatePath } from 'next/cache';
import { redirect, RedirectType } from 'next/navigation';
import { getSessionFromCookies } from '@/lib/auth';
import {
  addPerson,
  clearDay,
  removePerson,
  saveDay,
  saveWeekday,
  setPersonActive,
} from '@/lib/onCallStore';
import { savedHref, type SavedCode } from '@/lib/savedNotice';
import { isDay } from '@/lib/voice/onCall';
import { formatPhoneDisplay, toE164 } from '@/lib/voice/phone';
import { reservedNumbers } from '@/lib/voice/twilio';

const PAGE = '/admin/on-call/ring-order';

/** The schedule is changed by anyone signed in; the break-glass key is read-only. */
async function requireSession() {
  const session = await getSessionFromCookies();
  if (!session) throw new Error('Sign in to change the ring order');
  return session;
}

/** Whose phone a business call rings is an admin's call. */
async function requireAdmin() {
  const session = await requireSession();
  if (session.role !== 'admin') throw new Error('Admin access required');
  return session;
}

/** Back to the page with the line for what happened (Jim 12/2: a save that shows nothing reads as not saved). */
function back(code: SavedCode): never {
  revalidatePath(PAGE);
  // Replace, not push: the Back button should not walk through every save.
  redirect(savedHref(PAGE, code), RedirectType.replace);
}

const pick = (formData: FormData, key: string): string | null => {
  const v = formData.get(key);
  return typeof v === 'string' && v ? v : null;
};

export async function saveWeekAction(formData: FormData): Promise<void> {
  await requireSession();
  for (let weekday = 0; weekday < 7; weekday++) {
    await saveWeekday(weekday, [pick(formData, `first_${weekday}`), pick(formData, `second_${weekday}`)]);
  }
  back('week-saved');
}

export async function saveDayAction(formData: FormData): Promise<void> {
  await requireSession();
  const day = pick(formData, 'day');
  if (!day || !isDay(day)) back('no-day');
  await saveDay(day, [pick(formData, 'first'), pick(formData, 'second')]);
  back('day-saved');
}

export async function clearDayAction(formData: FormData): Promise<void> {
  await requireSession();
  const day = pick(formData, 'day');
  if (!day || !isDay(day)) back('no-day');
  await clearDay(day);
  back('day-cleared');
}

export type PersonState = { error?: string; success?: string };

export async function addPersonAction(_prev: PersonState, formData: FormData): Promise<PersonState> {
  await requireAdmin();
  const name = (pick(formData, 'name') ?? '').trim().slice(0, 80);
  const phone = toE164(pick(formData, 'phone'));
  if (!name) return { error: 'Enter a name.' };
  if (!phone) return { error: 'Enter a 10-digit cell number.' };
  if (reservedNumbers().has(phone)) {
    return { error: 'That is one of the business lines. Enter the person\'s own cell.' };
  }
  try {
    await addPerson(name, phone);
  } catch {
    return { error: `${formatPhoneDisplay(phone)} is already on the list.` };
  }
  revalidatePath(PAGE);
  return { success: `${name} added. Put them on a day below.` };
}

export async function setPersonActiveAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = pick(formData, 'id');
  if (!id) back('no-person');
  const active = formData.get('active') === 'true';
  await setPersonActive(id, active);
  back(active ? 'phone-on' : 'phone-off');
}

export async function removePersonAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = pick(formData, 'id');
  if (!id) back('no-person');
  if (formData.get('confirm') !== 'on') back('no-confirm');
  await removePerson(id);
  back('phone-removed');
}
