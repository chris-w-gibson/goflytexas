'use server';

import { revalidatePath } from 'next/cache';
import { redirect, RedirectType } from 'next/navigation';
import { getSessionFromCookies } from '@/lib/auth';
import { dayOffRange } from '@/lib/rotation';
import { savedHref, type SavedCode } from '@/lib/savedNotice';
import {
  addDayOff,
  addToRotation,
  moveInRotation,
  removeDayOff,
  removeFromRotation,
} from '@/lib/rotationStore';

const PAGE = '/admin/on-call';

/** Days off are set by anyone signed in; the break-glass key is read-only. */
async function requireSession() {
  const session = await getSessionFromCookies();
  if (!session) throw new Error('Sign in to change the rotation');
  return session;
}

/** Who is in the rotation, and in what order, is an admin's call. */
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

const pick = (formData: FormData, key: string): string => {
  const v = formData.get(key);
  return typeof v === 'string' ? v.trim() : '';
};

export async function addToRotationAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const userId = pick(formData, 'userId');
  if (!userId) back('no-person');
  await addToRotation(userId);
  back('rotation-added');
}

export async function removeFromRotationAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const userId = pick(formData, 'userId');
  if (!userId) back('no-person');
  await removeFromRotation(userId);
  back('rotation-removed');
}

export async function moveInRotationAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const userId = pick(formData, 'userId');
  const direction = pick(formData, 'direction');
  if (!userId || (direction !== 'up' && direction !== 'down')) back('no-person');
  await moveInRotation(userId, direction);
  back('rotation-moved');
}

export async function addDayOffAction(formData: FormData): Promise<void> {
  await requireSession();
  const userId = pick(formData, 'userId');
  const range = dayOffRange(pick(formData, 'start'), pick(formData, 'end'));
  if (!userId) back('no-person');
  if (!range) back('no-days');
  await addDayOff({ userId, ...range, note: pick(formData, 'note').slice(0, 120) || null });
  back('dayoff-added');
}

export async function removeDayOffAction(formData: FormData): Promise<void> {
  await requireSession();
  const id = pick(formData, 'id');
  if (!id) back('no-days');
  await removeDayOff(id);
  back('dayoff-removed');
}
