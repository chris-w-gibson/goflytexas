'use server';

import { revalidatePath } from 'next/cache';
import { getSessionFromCookies } from '@/lib/auth';
import { cleanNote, isUuid, NOT_POSTED, placesFromForm, postedMarks, readyFromForm, readyMarks } from '@/lib/media/rules';
import { mediaStorage, removeStored } from '@/lib/media/storage';
import { deleteMedia, getMedia, updateMedia } from '@/lib/media/store';

const PAGE = '/admin/media';

async function requireSession() {
  const session = await getSessionFromCookies();
  if (!session) throw new Error('Sign in to change the media library');
  return session;
}

/** Anyone signed in describes an item and ticks it ready to post, or takes the tick off (Jim 2026-12-01). */
export async function saveMediaAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const id = formData.get('id');
  if (!isUuid(id)) return;
  const item = await getMedia(id);
  if (!item) return;
  const marks = readyMarks(item, session.name || session.email, readyFromForm((name) => formData.get(name)), new Date());
  await updateMedia(id, {
    note: cleanNote(formData.get('note')),
    clearedToPost: marks.clearedToPost,
    clearedAt: marks.clearedAt,
    clearedByName: marks.clearedByName,
    postRequestedAt: marks.postRequestedAt,
    postRequestedByName: marks.postRequestedByName,
  });
  revalidatePath(PAGE);
}

/**
 * Anyone signed in marks a file as posted, with where, after putting it on a social page by
 * hand (Chris 2026-12-18: a person posts, the app does not). `undo=1` takes the mark off.
 * The tile says what is recorded, on the picture and under Details.
 */
export async function markPostedAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const id = formData.get('id');
  if (!isUuid(id)) return;
  const item = await getMedia(id);
  if (!item) return;
  const undo = formData.get('undo') === '1';
  if (undo ? !item.postedAt : Boolean(item.postedAt)) return; // a form sent twice changes nothing
  await updateMedia(
    id,
    undo ? NOT_POSTED : postedMarks(session.name || session.email, placesFromForm(formData.getAll('where')), new Date()),
  );
  revalidatePath(PAGE);
}

/** The person who added a file, or an admin, removes it — the file and its row. */
export async function deleteMediaAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  const id = formData.get('id');
  if (!isUuid(id) || formData.get('confirm') !== 'on') return;
  const item = await getMedia(id);
  if (!item) return;
  if (session.role !== 'admin' && item.uploadedBy !== session.uid) {
    throw new Error('Only the person who added this, or an admin, can delete it');
  }
  const storage = mediaStorage();
  if (storage) {
    await removeStored(storage, item.storageKey);
    if (item.thumbKey) await removeStored(storage, item.thumbKey);
  }
  await deleteMedia(id);
  revalidatePath(PAGE);
}
