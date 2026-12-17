import Link from 'next/link';
import { getSessionFromCookies } from '@/lib/auth';
import { centralShort } from '@/lib/centralTime';
import { drawsInBrowser, KIND_LABEL, parseView, showsIn, unseenReplies } from '@/lib/suggestions/rules';
import { listSuggestions, repliesFor } from '@/lib/suggestions/store';
import { reopenSuggestionAction } from './actions';
import { ReplyForm } from './ReplyForm';
import { SeenStamp } from './SeenStamp';
import { SuggestionForm } from './SuggestionForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Suggestions' };

/**
 * Suggestions and bug reports from the team (Jim 11/25). Anyone signed in
 * sends one and sees them all. Each one carries a conversation (Chris 12/16,
 * "like we do with EnviroLink"): anyone signed in replies, with a picture if it
 * helps, and an admin marks it done. A reply from someone else is new to the
 * person who sent the suggestion until they open this page. The break-glass
 * key reads the list and sends nothing.
 */
export default async function SuggestionsPage({ searchParams }: { searchParams: { view?: string | string[] } }) {
  const session = await getSessionFromCookies();
  const view = parseView(searchParams.view);
  const all = await listSuggestions('all');
  const replies = await repliesFor(all.map((s) => s.id));
  const me = session?.uid ?? null;
  const threads = all.map((s) => {
    const thread = replies.get(s.id) ?? [];
    return { s, thread, fresh: new Set(unseenReplies(s, thread, me).map((r) => r.id)) };
  });
  const rows = threads.filter((t) => showsIn(view, t.s.status, t.fresh.size));
  const admin = session?.role === 'admin';
  // Once this page is on the screen these are no longer new (`SeenStamp`): the number on
  // the tab clears, and "New" stays on this drawing of the page.
  const nowSeen = rows.filter((t) => t.fresh.size > 0).map((t) => t.s.id);

  return (
    <div className="space-y-6">
      {me && nowSeen.length > 0 && <SeenStamp ids={nowSeen} />}
      <div>
        <h1 className="text-2xl font-bold text-navy-900">Suggestions</h1>
        <p className="text-sm text-slate-600 mt-1">
          Something that should work differently, or something that broke. It goes to the person who looks after
          this hub, and the answer comes back here: a number on the Suggestions tab says a reply is waiting.
        </p>
      </div>

      {session ? (
        <SuggestionForm />
      ) : (
        <p className="text-sm text-slate-500">Sign in with your own account to send one.</p>
      )}

      <div className="flex gap-2 text-sm">
        <Pill label="Open" href="/admin/suggestions" active={view === 'open'} />
        <Pill label="All" href="/admin/suggestions?view=all" active={view === 'all'} />
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-slate-500" data-testid="suggestions-empty">
          {view === 'open' ? 'Nothing open.' : 'Nothing has been sent yet.'}
        </p>
      ) : (
        <ul className="space-y-3" data-testid="suggestions-list">
          {rows.map(({ s, thread, fresh }) => (
            <li key={s.id} id={`s-${s.id}`} className="bg-white border border-slate-200 rounded-xl p-4" data-testid="suggestion-row">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`inline-block rounded px-2 py-0.5 font-medium ${
                    s.kind === 'bug' ? 'bg-red-50 text-red-800' : 'bg-sky-100 text-sky-900'
                  }`}
                >
                  {KIND_LABEL[s.kind]}
                </span>
                <span className="text-slate-500">
                  {s.authorName} · {centralShort(s.createdAt)}
                </span>
                {s.status === 'done' && (
                  <span className="inline-block rounded px-2 py-0.5 font-medium bg-green-50 text-green-800">Done</span>
                )}
              </div>
              <p className="whitespace-pre-wrap text-sm text-slate-800 mt-2">{s.body}</p>
              {s.pictureKey &&
                (drawsInBrowser(s.pictureType) ? (
                  <a href={`/admin/suggestions/picture/${s.id}`} target="_blank" rel="noreferrer" className="block mt-3">
                    {/* A signed link from a private bucket: next/image cannot fetch it. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/admin/suggestions/picture/${s.id}`}
                      alt={`Picture sent with this ${KIND_LABEL[s.kind].toLowerCase()}`}
                      loading="lazy"
                      className="max-h-64 rounded-lg border border-slate-200"
                    />
                  </a>
                ) : (
                  <a
                    href={`/admin/suggestions/picture/${s.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block mt-3 text-sm text-sky-700 underline"
                  >
                    Open the picture
                  </a>
                ))}
              {s.reply && (
                <p className="text-sm text-slate-600 mt-3 border-l-2 border-green-200 pl-3" data-testid="suggestion-reply">
                  <span className="whitespace-pre-wrap">{s.reply}</span>
                  <span className="block text-xs text-slate-400 mt-1">
                    {s.closedByName}
                    {s.closedAt ? ` · ${centralShort(s.closedAt)}` : ''}
                  </span>
                </p>
              )}
              {thread.length > 0 && (
                <ol className="mt-3 space-y-3" data-testid="suggestion-thread">
                  {thread.map((r) => (
                    <li
                      key={r.id}
                      data-testid="suggestion-thread-reply"
                      className={`border-l-2 pl-3 ${fresh.has(r.id) ? 'border-amber-400' : 'border-slate-200'}`}
                    >
                      <p className="text-xs text-slate-500">
                        <span className="font-medium text-slate-700">{r.authorName}</span> · {centralShort(r.createdAt)}
                        {fresh.has(r.id) && (
                          <span
                            data-testid="reply-new"
                            className="ml-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900"
                          >
                            New
                          </span>
                        )}
                      </p>
                      {r.body && <p className="whitespace-pre-wrap text-sm text-slate-800 mt-1">{r.body}</p>}
                      {r.pictureKey &&
                        (drawsInBrowser(r.pictureType) ? (
                          <a href={`/admin/suggestions/reply-picture/${r.id}`} target="_blank" rel="noreferrer" className="block mt-2">
                            {/* A signed link from a private bucket: next/image cannot fetch it. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/admin/suggestions/reply-picture/${r.id}`}
                              alt={`Picture sent with the reply from ${r.authorName}`}
                              loading="lazy"
                              className="max-h-80 max-w-full rounded-lg border border-slate-200"
                            />
                          </a>
                        ) : (
                          <a
                            href={`/admin/suggestions/reply-picture/${r.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-block mt-2 text-sm text-sky-700 underline"
                          >
                            Open the picture
                          </a>
                        ))}
                    </li>
                  ))}
                </ol>
              )}
              {s.status === 'done' && (
                <p className="text-xs text-slate-400 mt-3" data-testid="suggestion-closed">
                  Marked done{s.closedByName ? ` by ${s.closedByName}` : ''}
                  {s.closedAt ? ` · ${centralShort(s.closedAt)}` : ''}
                </p>
              )}
              {session && <ReplyForm suggestionId={s.id} canClose={admin && s.status === 'open'} />}
              {admin && s.status === 'done' && (
                <form action={reopenSuggestionAction} className="mt-2">
                  <input type="hidden" name="id" value={s.id} />
                  <button type="submit" className="text-sm text-sky-700 underline">
                    Open it again
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Pill({ label, href, active }: { label: string; href: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={`px-3 py-1 rounded-full border ${
        active ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
      }`}
    >
      {label}
    </Link>
  );
}
