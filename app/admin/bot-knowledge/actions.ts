'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getSessionFromCookies } from '@/lib/auth';
import {
  createBotDocument,
  deleteBotDocument,
  extractText,
  UploadRefused,
  getBotDocument,
  invalidateKnowledgeCache,
  setBotDocumentActive,
  updateBotDocument,
} from '@/lib/botKnowledge';
import { checkEdit, checkNote } from '@/lib/botKnowledgeRules';

/** After any change: the list is drawn again and the assistants read the new text on their next turn. */
function changed() {
  invalidateKnowledgeCache();
  revalidatePath('/admin/bot-knowledge');
}

const uploadSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
});

export type UploadState = { error?: string; success?: string };

export async function uploadBotDocumentAction(
  _prev: UploadState,
  formData: FormData,
): Promise<UploadState> {
  const parsed = uploadSchema.safeParse({ title: formData.get('title') });
  if (!parsed.success) {
    return { error: parsed.error.issues.map((i) => i.message).join(', ') };
  }

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return { error: 'Choose a file to upload.' };
  }

  let content: string;
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    content = await extractText(buffer, file.name, file.type);
  } catch (err) {
    if (err instanceof UploadRefused) return { error: err.message };
    console.error(`[bot-knowledge] could not read "${file.name}" (${file.type}, ${file.size} bytes)`, err);
    return {
      error: 'This file could not be read. Type what it says in the box above for now.',
    };
  }

  const session = await getSessionFromCookies();
  await createBotDocument({
    title: parsed.data.title,
    filename: file.name,
    mimeType: file.type || 'application/octet-stream',
    content,
    uploadedBy: session?.uid ?? null,
    addedByName: session?.name ?? null,
  });

  changed();
  return { success: `"${parsed.data.title}" uploaded — the bot can use it now.` };
}

export async function toggleBotDocumentAction(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  const isActive = formData.get('isActive') === 'true';
  if (!id) return;
  await setBotDocumentActive(id, isActive);
  changed();
}

export async function deleteBotDocumentAction(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  if (!id) return;
  await deleteBotDocument(id);
  changed();
}

/**
 * A note typed into the box (Jim 2026-12-16: "need a way to update GFT bot by just typing in
 * the box"). It is kept as one more thing the assistants read, under the name of whoever typed it.
 */
export async function addBotNoteAction(_prev: UploadState, formData: FormData): Promise<UploadState> {
  const session = await getSessionFromCookies();
  if (!session) return { error: 'Sign in with your own account to type a note.' };
  const checked = checkNote(formData.get('title'), formData.get('content'));
  if (!checked.ok) return { error: checked.error };
  await createBotDocument({
    title: checked.title,
    filename: 'Typed note',
    mimeType: 'text/plain',
    content: checked.content,
    uploadedBy: session.uid,
    source: 'typed',
    addedByName: session.name || session.email,
  });
  changed();
  return { success: 'Saved. The website chat and the phone assistant use it from their next answer.' };
}

/** A document or a note, opened and changed. The words typed stay in the boxes when it is refused. */
export async function saveBotDocumentAction(_prev: UploadState, formData: FormData): Promise<UploadState> {
  const session = await getSessionFromCookies();
  if (!session) return { error: 'Sign in with your own account to change this.' };
  const id = String(formData.get('id') ?? '');
  const doc = id ? await getBotDocument(id).catch(() => undefined) : undefined;
  if (!doc) return { error: 'That one is no longer here. Go back to the list.' };
  const checked = checkEdit(formData.get('title'), formData.get('content'));
  if (!checked.ok) return { error: checked.error };
  if (checked.title !== doc.title || checked.content !== doc.content) {
    await updateBotDocument(id, { title: checked.title, content: checked.content }, session.name || session.email);
    changed();
  }
  redirect('/admin/bot-knowledge?saved=1');
}
