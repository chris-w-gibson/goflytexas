"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PICTURE_ACCEPT, REPLY_BODY_MAX } from "@/lib/suggestions/rules";

type State =
  { kind: "idle" } | { kind: "sending" } | { kind: "error"; text: string };

/**
 * The reply box under a suggestion: words, one picture (picked or pasted), or both.
 * An admin on an open one also has "Mark done", which sends what is typed, if anything,
 * and closes it.
 */
export function ReplyForm({
  suggestionId,
  canClose,
}: {
  suggestionId: string;
  canClose: boolean;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [pasted, setPasted] = useState<{ file: File; url: string } | null>(
    null,
  );
  useEffect(
    () => () => {
      if (pasted) URL.revokeObjectURL(pasted.url);
    },
    [pasted],
  );

  function takePaste(e: React.ClipboardEvent<HTMLFormElement>) {
    const image = Array.from(e.clipboardData.files).find((f) =>
      f.type.startsWith("image/"),
    );
    if (!image) return; // plain text pastes into the box as usual
    e.preventDefault();
    const ext = image.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
    const named =
      image.name && image.name !== "image.png"
        ? image
        : new File([image], `pasted-picture.${ext}`, { type: image.type });
    setPasted({ file: named, url: URL.createObjectURL(named) });
    setState({ kind: "idle" });
  }

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Which of the two buttons was pressed.
    const pressed = (e.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    setState({ kind: "sending" });
    try {
      const data = new FormData(e.currentTarget);
      const picked = data.get("picture");
      if (pasted && !(picked instanceof File && picked.size > 0))
        data.set("picture", pasted.file, pasted.file.name);
      if (pressed?.value === "done") data.set("done", "1");
      const res = await fetch("/admin/suggestions/reply", {
        method: "POST",
        body: data,
      });
      const answer = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !answer?.ok) {
        setState({
          kind: "error",
          text: answer?.error ?? "That did not send. Try it again.",
        });
        return;
      }
      formRef.current?.reset();
      setPasted(null);
      setState({ kind: "idle" });
      router.refresh();
    } catch {
      setState({
        kind: "error",
        text: "That did not send. Check the connection and try it again.",
      });
    }
  }

  const busy = state.kind === "sending";
  return (
    <details className="mt-3" data-testid="reply-box">
      <summary className="text-sm text-sky-700 cursor-pointer select-none">
        {canClose ? "Reply or mark done" : "Reply"}
      </summary>
      <form
        ref={formRef}
        onSubmit={send}
        onPaste={takePaste}
        data-testid="reply-form"
        className="mt-2 space-y-2"
      >
        <input type="hidden" name="id" value={suggestionId} />
        <textarea
          name="body"
          maxLength={REPLY_BODY_MAX}
          rows={2}
          aria-label="Reply"
          placeholder="Reply. Everyone signed in sees it. Paste a screenshot here to send it along."
          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
        />
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            name="picture"
            accept={PICTURE_ACCEPT}
            aria-label="A picture to send with the reply"
            className="text-sm max-w-full file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-sky-100 file:text-navy-900"
          />
          <button
            type="submit"
            name="press"
            value="reply"
            disabled={busy}
            className="bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy-800 disabled:opacity-50"
          >
            {busy ? "Sending…" : "Reply"}
          </button>
          {canClose && (
            <button
              type="submit"
              name="press"
              value="done"
              disabled={busy}
              title="Sends what is typed, if anything, and marks it done"
              className="px-3 py-2 rounded-lg text-sm font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Mark done
            </button>
          )}
        </div>
        {pasted && (
          <div
            data-testid="reply-pasted"
            className="flex items-center gap-3 text-sm text-slate-700"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={pasted.url}
              alt="The pasted picture"
              className="h-16 w-auto rounded border border-slate-200"
            />
            <span>Pasted picture. It goes with the reply.</span>
            <button
              type="button"
              onClick={() => setPasted(null)}
              className="text-xs border border-slate-300 rounded-lg px-2 py-1 hover:bg-slate-50"
            >
              Remove
            </button>
          </div>
        )}
        {state.kind === "error" && (
          <p role="alert" className="text-sm text-red-600">
            {state.text}
          </p>
        )}
      </form>
    </details>
  );
}
