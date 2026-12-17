'use server';

import { revalidatePath } from 'next/cache';
import { getSessionFromCookies } from '@/lib/auth';
import { isUuid } from '@/lib/media/rules';
import { reopenSuggestion } from '@/lib/suggestions/store';

const PAGE = '/admin/suggestions';

async function requireAdmin() {
  const session = await getSessionFromCookies();
  if (!session || session.role !== 'admin') throw new Error('Only an admin opens a suggestion again');
}

export async function reopenSuggestionAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = formData.get('id');
  if (!isUuid(id)) return;
  await reopenSuggestion(id);
  revalidatePath(PAGE);
}
