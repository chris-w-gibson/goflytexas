import { z } from 'zod';
import { checkCell } from './userPhone';

const inviteSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().email('Invalid email').max(200),
  role: z.enum(['admin', 'staff']),
});

export type Invite = { name: string; email: string; role: 'admin' | 'staff'; phone: string | null };
export type InviteCheck = { ok: true; invite: Invite } | { ok: false; error: string };

/**
 * What an admin typed on "Invite a user". The cell is optional. One that cannot be stored
 * refuses the whole invite, so nobody is created and emailed with the number left behind.
 */
export function checkInvite(
  typed: { name: unknown; email: unknown; role: unknown; phone: unknown },
  reserved: ReadonlySet<string>,
): InviteCheck {
  const parsed = inviteSchema.safeParse(typed);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => i.message).join(', ') };
  const cell = checkCell(typed.phone, reserved);
  if (!cell.ok) return cell;
  return { ok: true, invite: { ...parsed.data, phone: cell.phone } };
}
