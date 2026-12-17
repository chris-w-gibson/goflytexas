import Link from 'next/link';
import { getSessionFromCookies } from '@/lib/auth';
import { listBotDocuments } from '@/lib/botKnowledge';
import { changedLine, isTyped } from '@/lib/botKnowledgeRules';
import { NoteForm } from './NoteForm';
import { UploadForm } from './UploadForm';
import { deleteBotDocumentAction, toggleBotDocumentAction } from './actions';
import { centralDay } from '@/lib/centralTime';

export const dynamic = 'force-dynamic';

function formatBytes(text: string): string {
  const bytes = Buffer.byteLength(text, 'utf-8');
  return bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
}

export default async function BotKnowledgePage({ searchParams }: { searchParams: { saved?: string | string[] } }) {
  const [session, docs] = await Promise.all([getSessionFromCookies(), listBotDocuments()]);
  const active = docs.filter((d) => d.isActive);
  const notes = active.filter((d) => isTyped(d.source)).length;
  const files = active.length - notes;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Bot Knowledge</h1>
        <p className="text-sm text-slate-600 mt-1" data-testid="knowledge-count">
          The website chat and the phone assistant answer from {files} document{files === 1 ? '' : 's'} and {notes}{' '}
          typed note{notes === 1 ? '' : 's'}. Type a note, upload a file, or open one to read and change it.
        </p>
      </div>

      {searchParams.saved && (
        <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2" data-testid="knowledge-saved">
          Saved. The assistants use it from their next answer.
        </p>
      )}

      {session ? (
        <NoteForm />
      ) : (
        <p className="text-sm text-slate-500">Sign in with your own account to type a note.</p>
      )}

      <UploadForm />

      {docs.length === 0 ? (
        <p className="text-slate-500 text-sm">
          Nothing yet. Type a note or upload the first document above: rates, discovery flight info,
          insurance requirements, club details.
        </p>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {docs.map((doc) => (
            <div key={doc.id} className="p-4 flex flex-wrap items-start gap-3" data-testid="knowledge-row">
              <div className="flex-1 min-w-[220px]">
                <p className="font-medium text-navy-900">
                  {isTyped(doc.source) && (
                    <span className="mr-2 inline-block rounded bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-900 align-middle">
                      Typed note
                    </span>
                  )}
                  {doc.title}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isTyped(doc.source) ? doc.addedByName ?? 'Typed' : `${doc.filename} · ${formatBytes(doc.content)}`} ·{' '}
                  {centralDay(doc.createdAt)}
                  {doc.updatedAt && (
                    <span data-testid="knowledge-changed"> · {changedLine(doc.updatedByName, centralDay(doc.updatedAt))}</span>
                  )}
                </p>
                <details className="mt-2">
                  <summary className="text-xs text-sky-700 cursor-pointer select-none">
                    {isTyped(doc.source) ? 'Read it' : 'Preview extracted text'}
                  </summary>
                  <pre className="mt-2 text-xs text-slate-700 bg-slate-50 rounded-lg p-3 max-h-48 overflow-auto whitespace-pre-wrap">
                    {doc.content.slice(0, 2000)}
                    {doc.content.length > 2000 ? '\n…' : ''}
                  </pre>
                </details>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`text-xs px-2 py-1 rounded-full ${
                    doc.isActive
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {doc.isActive ? 'Active' : 'Inactive'}
                </span>
                <Link
                  href={`/admin/bot-knowledge/${doc.id}`}
                  className="text-xs border border-slate-300 rounded-lg px-2 py-1 hover:bg-slate-50"
                >
                  Open and edit
                </Link>
                <form action={toggleBotDocumentAction}>
                  <input type="hidden" name="id" value={doc.id} />
                  <input type="hidden" name="isActive" value={String(!doc.isActive)} />
                  <button
                    type="submit"
                    className="text-xs border border-slate-300 rounded-lg px-2 py-1 hover:bg-slate-50"
                  >
                    {doc.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </form>
                <form action={deleteBotDocumentAction}>
                  <input type="hidden" name="id" value={doc.id} />
                  <button
                    type="submit"
                    className="text-xs border border-red-200 text-red-600 rounded-lg px-2 py-1 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </form>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
