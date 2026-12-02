'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BODY_MAX, PICTURE_ACCEPT } from '@/lib/suggestions/rules';

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; text: string };

export function SuggestionForm() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<State>({ kind: 'idle' });
  // A picture pasted from the clipboard (a screen clip, a copied photo): Jim 12/1,
  // "like we have in EnviroLink where you can paste a picture or clip to explain".
  const [pasted, setPasted] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => () => {
    if (pasted) URL.revokeObjectURL(pasted.url);
  }, [pasted]);

  function takePaste(e: React.ClipboardEvent<HTMLFormElement>) {
    const image = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'));
    if (!image) return; // plain text pastes into the box as usual
    e.preventDefault();
    const ext = image.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
    const named = image.name && image.name !== 'image.png' ? image : new File([image], `pasted-picture.${ext}`, { type: image.type });
    setPasted({ file: named, url: URL.createObjectURL(named) });
    setState({ kind: 'idle' });
  }

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState({ kind: 'sending' });
    try {
      const data = new FormData(e.currentTarget);
      const picked = data.get('picture');
      // A picture chosen with the button wins; otherwise the pasted one goes.
      if (pasted && !(picked instanceof File && picked.size > 0)) data.set('picture', pasted.file, pasted.file.name);
      const res = await fetch('/admin/suggestions/submit', { method: 'POST', body: data });
      const answer = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !answer?.ok) {
        setState({ kind: 'error', text: answer?.error ?? 'That did not send. Try it again.' });
        return;
      }
      formRef.current?.reset();
      setPasted(null);
      setState({ kind: 'sent' });
      router.refresh();
    } catch {
      setState({ kind: 'error', text: 'That did not send. Check the connection and try it again.' });
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={send}
      onPaste={takePaste}
      data-testid="suggestion-form"
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
    >
      <h2 className="font-semibold text-navy-900">Send a suggestion or report a bug</h2>
      <fieldset className="flex gap-4 text-sm">
        <legend className="sr-only">What is it</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="kind" value="suggestion" defaultChecked /> Suggestion
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="kind" value="bug" /> Bug
        </label>
      </fieldset>
      <textarea
        name="body"
        required
        minLength={3}
        maxLength={BODY_MAX}
        rows={4}
        placeholder="What should change, or what went wrong and where"
        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
      />
      <label className="block text-sm text-slate-600">
        A picture, if it helps. Paste a screenshot or a clip anywhere in this box, or pick a file.
        <input
          type="file"
          name="picture"
          accept={PICTURE_ACCEPT}
          className="block mt-1 text-sm file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-sky-100 file:text-navy-900"
        />
      </label>
      {pasted && (
        <div data-testid="suggestion-pasted" className="flex items-center gap-3 text-sm text-slate-700">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pasted.url} alt="The pasted picture" className="h-16 w-auto rounded border border-slate-200" />
          <span>Pasted picture. It goes with the suggestion.</span>
          <button type="button" onClick={() => setPasted(null)} className="text-xs border border-slate-300 rounded-lg px-2 py-1 hover:bg-slate-50">
            Remove
          </button>
        </div>
      )}
      {state.kind === 'error' && (
        <p role="alert" className="text-sm text-red-600">
          {state.text}
        </p>
      )}
      {state.kind === 'sent' && (
        <p data-testid="suggestion-sent" className="text-sm text-emerald-700">
          Sent. It is on the list below.
        </p>
      )}
      <button
        type="submit"
        disabled={state.kind === 'sending'}
        className="bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy-800 disabled:opacity-50"
      >
        {state.kind === 'sending' ? 'Sending…' : 'Send'}
      </button>
    </form>
  );
}
