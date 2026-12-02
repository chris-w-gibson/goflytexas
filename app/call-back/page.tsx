import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getLeadByContactToken } from '@/lib/leads';
import {
  callbackOn,
  callbackRefusalWords,
  cellEnding,
  planCallback,
  type CallbackRefusal,
} from '@/lib/voice/callback';
import { callbackDeps } from '@/lib/voice/callbackDeps';
import { startCallback } from '@/lib/voice/callbackFlow';
import { callbackStaff } from '@/lib/voice/callbackStore';
import { showPhone, telHref } from '@/lib/voice/phone';

// "Call through the GoFlyTexas line" from the lead email (Jim 2026-11-27: the
// customer sees GoFlyTexas calling and the conversation lands on the lead).
// GET only shows the button; the POST rings the cell (mail scanners open
// links, and a scanner must never make a phone ring).
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

const REFUSALS: readonly CallbackRefusal[] = [
  'off',
  'no_line',
  'no_customer_phone',
  'no_person',
  'no_cell',
  'own_number',
  'in_progress',
  'failed',
];

async function ringAction(formData: FormData) {
  'use server';
  const token = String(formData.get('token') ?? '');
  if (!token) return;
  const lead = await getLeadByContactToken(token).catch(() => undefined);
  if (!lead) redirect('/call-back');
  // The cell that rings is the one saved for the person the lead went to, never a number from the form.
  const staff = await callbackStaff(lead.ownerId);
  const r = await startCallback(callbackDeps(), { lead, staff });
  revalidatePath('/admin/calls');
  redirect(`/call-back?token=${encodeURIComponent(token)}&${r.ok ? 'placed=1' : `why=${r.why}`}`);
}

export default async function CallBackPage({
  searchParams,
}: {
  searchParams?: { token?: string; placed?: string; why?: string };
}) {
  const token = searchParams?.token;
  const lead = token ? await getLeadByContactToken(token).catch(() => undefined) : undefined;

  if (!lead) {
    return (
      <Layout>
        <h1 className="text-2xl font-bold mb-2">Link not recognised</h1>
        <p className="text-slate-600">
          This call link is missing or no longer valid. Open the lead in the{' '}
          <Link href="/admin/leads" className="text-sky-700 hover:underline">admin console</Link>{' '}
          instead.
        </p>
      </Layout>
    );
  }

  const staff = await callbackStaff(lead.ownerId).catch(() => null);
  const deps = callbackDeps();
  const plan = planCallback({
    on: callbackOn(),
    lineReady: !!deps.twilio && !!deps.from,
    leadPhone: lead.phone,
    staff,
    reserved: deps.reserved,
    live: false,
  });
  const placed = searchParams?.placed === '1';
  const why = REFUSALS.find((r) => r === searchParams?.why);
  const ending = cellEnding(staff?.phone);

  return (
    <Layout>
      <h1 className="text-2xl font-bold mb-1">Call {lead.name} through the GoFlyTexas line</h1>
      <p className="text-slate-600 text-sm mb-4">
        {lead.phone ? <span>{showPhone(lead.phone)}</span> : <span>No phone number on this lead</span>}
        {lead.flightInterest ? <span> · {lead.flightInterest}</span> : null}
      </p>

      {placed ? (
        <div
          className="mb-4 rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800"
          data-testid="callback-placed"
        >
          Ringing {staff?.name ? `${staff.name}'s` : 'your'} cell{ending ? ` (ending ${ending})` : ''} now. Pick up
          and press 1, and we ring {lead.name}.
        </div>
      ) : null}
      {why ? (
        <div
          className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900"
          data-testid="callback-refused"
        >
          {callbackRefusalWords(why, staff?.name)}
        </div>
      ) : null}

      {plan.ok ? (
        <>
          <ol className="list-decimal pl-5 text-sm text-slate-700 space-y-1 mb-4">
            <li>
              We ring {plan.staff.name}&rsquo;s cell (ending {plan.staff.phone.slice(-4)}) from the GoFlyTexas number.
            </li>
            <li>Pick up and press 1.</li>
            <li>We ring {lead.name}, who sees GoFlyTexas calling.</li>
          </ol>
          <form action={ringAction}>
            <input type="hidden" name="token" value={lead.contactToken} />
            <button
              type="submit"
              className="bg-navy-900 text-white px-5 py-3 rounded-lg font-semibold hover:bg-navy-800 w-full"
              data-testid="callback-ring"
            >
              {placed ? 'Ring my cell again' : 'Ring my cell'}
            </button>
          </form>
          <p className="text-slate-500 text-xs mt-3">
            The call is recorded, and a summary is written on the lead sheet when it ends. Nothing is dialed
            until you press 1.
          </p>
        </>
      ) : (
        <>
          {why === plan.why ? null : (
            <p className="text-sm text-slate-700 mb-4" data-testid="callback-unavailable">
              {callbackRefusalWords(plan.why, staff?.name)}
            </p>
          )}
          {lead.phone ? (
            <a
              href={telHref(lead.phone) ?? `tel:${lead.phone}`}
              className="inline-block border border-navy-900 text-navy-900 px-5 py-3 rounded-lg font-semibold w-full text-center"
            >
              Call {showPhone(lead.phone)} from this phone
            </a>
          ) : null}
        </>
      )}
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
