import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSessionFromCookies } from '@/lib/auth';
import { getBotDocument } from '@/lib/botKnowledge';
import { isTyped } from '@/lib/botKnowledgeRules';
import { isUuid } from '@/lib/media/rules';
import { EditForm } from './EditForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Bot Knowledge' };

/**
 * One document or typed note, open to read and change (Jim 2026-12-16). Only the text taken
 * out of an uploaded file was ever kept, so this text is the document.
 */
export default async function BotDocumentPage({ params }: { params: { id: string } }) {
  if (!isUuid(params.id)) notFound();
  const [session, doc] = await Promise.all([getSessionFromCookies(), getBotDocument(params.id)]);
  if (!doc) notFound();
  const typed = isTyped(doc.source);
  return (
    <div className="space-y-4 max-w-4xl">
      <div>
        <Link href="/admin/bot-knowledge" className="text-sm text-sky-700">
          ← Back to Bot Knowledge
        </Link>
        <h1 className="text-2xl font-bold mt-2">{doc.title}</h1>
        <p className="text-sm text-slate-600 mt-1">
          {typed
            ? 'A typed note. Saving changes what the website chat and the phone assistant say from their next answer.'
            : `The text taken from ${doc.filename}. Saving changes what the assistants read; the file itself was never kept.`}
          {!doc.isActive && ' It is switched off, so the assistants are not reading it now.'}
        </p>
      </div>
      {session ? (
        <EditForm id={doc.id} title={doc.title} content={doc.content} />
      ) : (
        <>
          <p className="text-sm text-slate-500">Sign in with your own account to change this.</p>
          <pre className="text-sm text-slate-800 bg-white border border-slate-200 rounded-xl p-4 whitespace-pre-wrap">{doc.content}</pre>
        </>
      )}
    </div>
  );
}
