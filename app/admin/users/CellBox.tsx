'use client';

import { useRef, useState, useTransition } from 'react';
import { formatPhoneTyping } from '@/lib/phoneTyping';
import { saveUserCell } from './actions';

type Note = { tone: 'ok' | 'bad'; text: string };

/**
 * One person's cell on the Users page. It saves when the box is left, and says
 * so (Jim 12/1: "the user phone numbers are not saving": numbers were typed and
 * the Save cell button was never pressed, so nothing was sent). The button is
 * still there for anyone who looks for one.
 */
export function CellBox({ userId, name, saved }: { userId: string; name: string; saved: string }) {
  const [value, setValue] = useState(saved);
  const [stored, setStored] = useState(saved);
  const [note, setNote] = useState<Note | null>(null);
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);

  function save() {
    if (busy.current || value === stored) return;
    busy.current = true;
    const typed = value;
    startTransition(async () => {
      try {
        const result = await saveUserCell(userId, typed);
        if (result.ok) {
          setStored(result.shown);
          setValue(result.shown);
          setNote({ tone: 'ok', text: result.shown ? 'Saved' : 'Removed' });
        } else {
          setNote({ tone: 'bad', text: `Not saved. ${result.error}` });
        }
      } catch {
        setNote({ tone: 'bad', text: 'Not saved. Try again.' });
      } finally {
        busy.current = false;
      }
    });
  }

  return (
    <form
      className="flex items-center gap-2"
      data-testid="user-cell"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <input
        type="tel"
        inputMode="tel"
        autoComplete="off"
        name="phone"
        value={value}
        onChange={(e) => {
          setValue(formatPhoneTyping(e.target.value));
          setNote(null);
        }}
        onBlur={save}
        placeholder="Cell"
        aria-label={`Cell for ${name}`}
        className="w-36 border border-slate-300 rounded-lg px-2 py-1 text-sm"
      />
      <button
        type="submit"
        disabled={pending}
        className="text-xs border border-slate-300 rounded-lg px-2 py-1 hover:bg-slate-50 disabled:opacity-60"
      >
        {pending ? 'Saving…' : 'Save cell'}
      </button>
      {note && (
        <span
          role={note.tone === 'bad' ? 'alert' : 'status'}
          data-testid="user-cell-note"
          className={`text-xs ${note.tone === 'bad' ? 'text-red-600' : 'text-emerald-700'}`}
        >
          {note.text}
        </span>
      )}
    </form>
  );
}
