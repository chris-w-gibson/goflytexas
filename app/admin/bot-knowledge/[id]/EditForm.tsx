'use client';

import Link from 'next/link';
import { useFormState, useFormStatus } from 'react-dom';
import { TITLE_MAX } from '@/lib/botKnowledgeRules';
import { saveBotDocumentAction, type UploadState } from '../actions';

const initialState: UploadState = {};

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy-800 disabled:opacity-50"
    >
      {pending ? 'Saving…' : 'Save'}
    </button>
  );
}

/** One document or note, open: its name and every word the assistant reads from it. */
export function EditForm({ id, title, content }: { id: string; title: string; content: string }) {
  const [state, formAction] = useFormState(saveBotDocumentAction, initialState);
  return (
    <form action={formAction} data-testid="edit-form" className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
      <input type="hidden" name="id" value={id} />
      <div>
        <label htmlFor="title" className="block text-sm font-medium mb-1">
          Name
        </label>
        <input
          id="title"
          type="text"
          name="title"
          required
          maxLength={TITLE_MAX}
          defaultValue={title}
          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label htmlFor="content" className="block text-sm font-medium mb-1">
          What the assistant reads
        </label>
        <textarea
          id="content"
          name="content"
          required
          rows={22}
          defaultValue={content}
          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono leading-relaxed"
        />
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-red-600" data-testid="edit-error">
          {state.error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <SaveButton />
        <Link href="/admin/bot-knowledge" className="text-sm text-slate-600 underline">
          Back without saving
        </Link>
      </div>
    </form>
  );
}
