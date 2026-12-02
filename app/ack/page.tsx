import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { addLeadNote, getLeadByContactToken, markContactedByToken } from '@/lib/leads';
import { formatDuration, responseState } from '@/lib/followup';
import { FOLLOW_THROUGH, OUTCOME_OPTIONS, composeReachedOutNote } from '@/lib/outcomes';
import { ownerOf } from '@/lib/rotationStore';

// "I've reached out" from the owner notification email (Jim 2026-08-31):
// multi-select what actually happened, add a note, say who did it — all of it
// lands on the lead sheet in admin as a note, and the first touch stamps the
// response time. GET only shows the form; the POST records (mail scanners).
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

async function ackAction(formData: FormData) {
  'use server';
  const token = String(formData.get('token') ?? '');
  if (!token) return;
  const author = String(formData.get('author') ?? '').trim() || 'Unknown';
  const outcomes = formData.getAll('outcome').map(String);
  const note = String(formData.get('note') ?? '');
  const lead = await markContactedByToken(token);
  if (lead) {
    await addLeadNote({
      leadId: lead.id,
      authorName: author,
      body: composeReachedOutNote(
        outcomes,
        Object.fromEntries(FOLLOW_THROUGH.map((q) => [q.id, String(formData.get(q.id) ?? '')])),
        note,
      ),
    });
  }
  revalidatePath('/admin');
  revalidatePath('/admin/leads');
  redirect(`/ack?token=${encodeURIComponent(token)}&saved=1`);
}

export default async function AckPage({
  searchParams,
}: {
  searchParams?: { token?: string; saved?: string };
}) {
  const token = searchParams?.token;
  const lead = token ? await getLeadByContactToken(token).catch(() => undefined) : undefined;

  if (!lead) {
    return (
      <Layout>
        <h1 className="text-2xl font-bold mb-2">Link not recognised</h1>
        <p className="text-slate-600">
          This acknowledge link is missing or no longer valid. Open the lead in the{' '}
          <Link href="/admin/leads" className="text-sky-700 hover:underline">admin console</Link>{' '}
          instead.
        </p>
      </Layout>
    );
  }

  const state = responseState(lead);
  // The lead went to one person (Jim 2026-11-22), so their name is filled in.
  const owner = await ownerOf(lead).catch(() => null);
  const saved = searchParams?.saved === '1';

  return (
    <Layout>
      {saved ? (
        <div className="mb-4 rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800">
          Saved — the note is on the lead sheet in{' '}
          <Link href={`/admin/leads/${lead.id}`} className="underline">admin</Link>.
        </div>
      ) : null}
      {state.kind === 'responded' ? (
        <p
          data-testid="reached-out-mark"
          className="inline-block mb-3 rounded-lg bg-green-700 text-white border-2 border-blue-700 px-3 py-1.5 text-sm font-semibold"
        >
          &#10003; Reached out
        </p>
      ) : null}
      <h1 className="text-2xl font-bold mb-1">Reached out to {lead.name}?</h1>
      <p className="text-slate-600 text-sm mb-2">
        {lead.phone ? <span>{lead.phone} · </span> : null}
        {lead.email}
        {lead.flightInterest ? <span> · {lead.flightInterest}</span> : null}
      </p>
      {state.kind === 'responded' ? (
        <p className="text-sm mb-4 text-green-800">
          First reached {formatDuration(state.ms)} after they came in — log any further
          touches below.
        </p>
      ) : state.kind === 'waiting' ? (
        <p className={`text-sm mb-4 ${state.slow ? 'text-red-700' : 'text-slate-600'}`}>
          Came in {formatDuration(state.ms)} ago.
        </p>
      ) : null}
      <form action={ackAction} className="space-y-4">
        <input type="hidden" name="token" value={lead.contactToken} />
        <fieldset>
          <legend className="text-sm font-semibold mb-2">What happened? (pick all that apply)</legend>
          <div className="space-y-2">
            {OUTCOME_OPTIONS.map((o) => (
              <label key={o.id} className="flex items-center gap-2.5 text-sm text-slate-800">
                <input
                  type="checkbox"
                  name="outcome"
                  value={o.id}
                  className="h-4 w-4 rounded border-slate-300 text-green-700 focus:ring-green-600"
                />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold mb-1">
            Where does it stand? <span className="font-normal text-slate-500">(answer what applies)</span>
          </legend>
          {FOLLOW_THROUGH.map((q) => (
            <div key={q.id}>
              <label htmlFor={`ack-${q.id}`} className="block text-sm text-slate-800 mb-1">
                {q.ask}
              </label>
              <input
                id={`ack-${q.id}`}
                name={q.id}
                maxLength={300}
                placeholder={q.hint}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
          ))}
        </fieldset>
        <div>
          <label htmlFor="ack-note" className="block text-sm font-semibold mb-1">
            Anything else? <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <textarea
            id="ack-note"
            name="note"
            rows={2}
            maxLength={2000}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="ack-author" className="block text-sm font-semibold mb-1">
            Your name
          </label>
          <input
            id="ack-author"
            name="author"
            required
            maxLength={80}
            defaultValue={owner?.name ?? ''}
            placeholder="So the lead sheet shows who reached out"
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          className={
            state.kind === 'responded'
              ? 'bg-green-700 text-white border-2 border-blue-700 px-5 py-3 rounded-lg font-semibold hover:bg-green-800 w-full'
              : 'bg-white text-blue-700 border-2 border-blue-700 px-5 py-3 rounded-lg font-semibold hover:bg-blue-50 w-full'
          }
        >
          {state.kind === 'responded' ? 'Save another note' : <>Save — I&rsquo;ve reached out</>}
        </button>
      </form>
      <p className="text-slate-500 text-xs mt-3">
        This adds the note to the lead sheet in admin
        {state.kind === 'responded' ? '.' : ' and stamps the first-response time.'} Nothing is
        sent to the customer.
      </p>
    </Layout>
  );
}

function Layout({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="bg-white rounded-lg shadow border border-slate-200 max-w-lg w-full p-8">
        {children}
        <hr className="my-6 border-slate-200" />
        <p className="text-xs text-slate-500">GoFlyTexas · lead follow-through</p>
      </div>
    </main>
  );
}
