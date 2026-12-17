'use client';

import { useEffect, useRef } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { NOTE_MAX, TITLE_MAX } from '@/lib/botKnowledgeRules';
import { addBotNoteAction, type UploadState } from './actions';

const initialState: UploadState = {};

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy-800 disabled:opacity-50"
    >
      {pending ? 'Saving…' : 'Save note'}
    </button>
  );
}

/** The box to tell the assistant something by typing it (Jim 2026-12-16). */
export function NoteForm() {
  const [state, formAction] = useFormState(addBotNoteAction, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  // The box empties once the note is saved, and keeps what was typed when it is refused.
  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state]);

  return (
    <form
      ref={formRef}
      action={formAction}
      data-testid="note-form"
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
    >
      <h2 className="font-semibold text-navy-900">Tell the assistant something</h2>
      <p className="text-sm text-slate-600">
        Type it the way you would tell someone new at the front desk, in full sentences. The website chat and the
        phone assistant both use it from their next answer. If it disagrees with a document below, the note is
        what they go by.
      </p>
      <textarea
        name="content"
        required
        maxLength={NOTE_MAX}
        rows={4}
        aria-label="What the assistant should know"
        placeholder="e.g. We are closed December 24 and 25. Discovery flights can still be booked for the days after."
        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
      />
      <input
        type="text"
        name="title"
        maxLength={TITLE_MAX}
        aria-label="A short name for this note"
        placeholder="A short name for the list, if you want one"
        className="w-full md:w-1/2 border border-slate-300 rounded-lg px-3 py-2 text-sm"
      />
      <p className="text-xs text-slate-500">
        This changes what the assistant says. It does not change a price printed on the website.
      </p>
      {state.error && (
        <p role="alert" className="text-sm text-red-600" data-testid="note-error">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="text-sm text-emerald-700" data-testid="note-saved">
          {state.success}
        </p>
      )}
      <SaveButton />
    </form>
  );
}
