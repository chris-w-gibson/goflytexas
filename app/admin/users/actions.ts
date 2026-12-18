'use server';

import { revalidatePath } from 'next/cache';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { passwordResetTokens, users } from '@/lib/db/schema';
import {
  createPasswordResetToken,
  createUser,
  generateRandomToken,
  getSessionFromCookies,
  getUserByEmail,
  getUserById,
} from '@/lib/auth';
import { sendPasswordResetEmail, sendUserInvite } from '@/lib/email';
import { redirect } from 'next/navigation';
import { checkCell } from '@/lib/userPhone';
import { formatPhoneDisplay } from '@/lib/voice/phone';
import { checkInvite } from '@/lib/userInvite';
import { tooSoon } from '@/lib/passwordResetNotice';
import { reservedNumbers } from '@/lib/voice/twilio';
import { checkName, type RenameOutcome } from '@/lib/userName';

async function requireAdmin() {
  const session = await getSessionFromCookies();
  if (!session || session.role !== 'admin') {
    throw new Error('Admin access required');
  }
  return session;
}

export type InviteState = { error?: string; success?: string };

export async function inviteUserAction(
  _prev: InviteState,
  formData: FormData,
): Promise<InviteState> {
  await requireAdmin();

  const check = checkInvite(
    {
      name: formData.get('name'),
      email: formData.get('email'),
      role: formData.get('role'),
      phone: formData.get('phone'),
    },
    reservedNumbers(),
  );
  if (!check.ok) return { error: check.error };
  const invite = check.invite;

  const existing = await getUserByEmail(invite.email);
  if (existing) {
    return { error: 'A user with that email already exists.' };
  }

  const tempPassword = generateRandomToken(9); // 12-char urlsafe temp password
  const user = await createUser({
    email: invite.email,
    name: invite.name,
    password: tempPassword,
    role: invite.role,
    mustChangePassword: true,
    phone: invite.phone,
  });

  try {
    await sendUserInvite(user.email, user.name, tempPassword);
  } catch {
    return {
      error:
        'User was created, but the invite email failed to send. Use "Send password reset" on their row instead.',
    };
  }

  revalidatePath('/admin/users');
  return {
    success: `Invite sent to ${user.email} — they'll set their own password on first login.`,
  };
}

export async function toggleUserDisabledAction(formData: FormData) {
  const session = await requireAdmin();
  const id = String(formData.get('id') ?? '');
  const disable = formData.get('disable') === 'true';
  if (!id) return;
  if (id === session.uid && disable) {
    throw new Error("You can't disable your own account.");
  }
  const target = await getUserById(id);
  if (!target) return;
  await db.update(users).set({ disabled: disable }).where(eq(users.id, id));
  revalidatePath('/admin/users');
}

export async function sendPasswordResetAction(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get('id') ?? '');
  if (!id) return;
  const target = await getUserById(id);
  if (!target || target.disabled) return;
  const back = (outcome: string) => `/admin/users?reset=${encodeURIComponent(id)}&outcome=${outcome}`;
  // The page used to show nothing after a press, so one reset became fifteen emails.
  const [last] = await db
    .select({ at: passwordResetTokens.createdAt })
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.userId, target.id))
    .orderBy(desc(passwordResetTokens.createdAt))
    .limit(1);
  if (tooSoon(last?.at, new Date())) redirect(back('wait'));
  let sent = true;
  try {
    const rawToken = await createPasswordResetToken(target.id);
    await sendPasswordResetEmail(target.email, target.name, rawToken);
  } catch (err) {
    console.error('[users] password reset email failed', err instanceof Error ? err.message : err);
    sent = false;
  }
  redirect(back(sent ? 'sent' : 'failed'));
}

/**
 * An admin changes a person's name (Jim 2026-12-17: "Why is it just Joe? … I can't edit
 * them"). A plain form, so the row can say what happened. The person's own "Signed in as"
 * line keeps the old name until they sign in again: it is read from their session.
 */
export async function renameUserAction(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get('id') ?? '');
  const target = id ? await getUserById(id) : undefined;
  if (!target) return;
  const back = (outcome: RenameOutcome) => `/admin/users?renamed=${encodeURIComponent(id)}&outcome=${outcome}`;
  const check = checkName(formData.get('name'));
  if (!check.ok) redirect(back(String(formData.get('name') ?? '').trim() ? 'long' : 'empty'));
  if (check.name === target.name) redirect(back('same'));
  await db.update(users).set({ name: check.name, updatedAt: new Date() }).where(eq(users.id, target.id));
  revalidatePath('/admin/users');
  revalidatePath('/admin/on-call');
  revalidatePath('/admin');
  redirect(back('saved'));
}

export type CellSave = { ok: true; shown: string } | { ok: false; error: string };

/**
 * An admin keeps each person's cell. Called by the box itself when it is left
 * (`CellBox`), so it answers with what was stored or why nothing was.
 */
export async function saveUserCell(id: string, typed: string): Promise<CellSave> {
  await requireAdmin();
  const target = typeof id === 'string' && id ? await getUserById(id) : undefined;
  if (!target) return { ok: false, error: 'That person is no longer on the list.' };
  const check = checkCell(typed, reservedNumbers());
  if (!check.ok) return check;
  await db.update(users).set({ phone: check.phone, updatedAt: new Date() }).where(eq(users.id, target.id));
  revalidatePath('/admin/users');
  return { ok: true, shown: formatPhoneDisplay(check.phone) ?? '' };
}
