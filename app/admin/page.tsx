import Link from 'next/link';
import { attributionLabel } from '@/lib/attribution';
import { countLeads, getResponseStats, listLeads } from '@/lib/leads';
import {
  leadListHref,
  parseLeadListParams,
  PIPELINE_STATUSES,
  statusBadgeClass,
  subscriptionLabel,
  type LeadListParams,
} from '@/lib/leadFilters';
import { formatDuration, responseState } from '@/lib/followup';
import { flightInterestLabel } from '@/lib/constants';
import { whatTheyDid } from '@/lib/rotation';
import { lastHumanNotes, ownerNames } from '@/lib/rotationStore';
import { centralDate, centralDateBrief } from '@/lib/centralTime';
import { showPhone } from '@/lib/voice/phone';
import { followUpState } from '@/lib/followUpReminder';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

// The short names the pills and the table use; the lead sheet spells Converted out as "(booked)".
const STAGE_LABELS: Record<(typeof PIPELINE_STATUSES)[number], string> = {
  new: 'New',
  contacted: 'Contacted',
  converted: 'Converted',
  gave_up: 'Gave up',
};

// Jim 2026-09-24 (GFT Hub): a name search box, archive for settled contacts,
// and subscribed/unsubscribed shown apart from the pipeline status.
// Jim 2026-11-22: "who that lead went to and then what they did with it.
// Jim 2026-12-17: Dashboard and Leads are one page, named Dashboard, and it opens on the
// leads ("When I log in, I land on Dashboard. I really go straight to Leads"). What the old
// Dashboard had that the list did not is kept small above the table: the three response
// numbers as one line, and the counts on the filter pills. Its "Recent leads" table went:
// it was the first ten rows of this one.
export default async function AdminDashboard({
  searchParams,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const params = parseLeadListParams(searchParams);
  const leads = await listLeads({
    status: params.status,
    q: params.q,
    view: params.view,
    subscribed: params.subscribed,
    owner: params.owner,
  });
  const [names, notes, counts, response] = await Promise.all([
    ownerNames(),
    lastHumanNotes(leads.map((l) => l.id)),
    countLeads(),
    getResponseStats(),
  ]);
  // The pill counts are the working list (archived left out), whatever is being searched.
  const stageCount: Record<(typeof PIPELINE_STATUSES)[number], number> = {
    new: counts.new_,
    contacted: counts.contacted,
    converted: counts.converted,
    gave_up: counts.gaveUp,
  };
  const people = Array.from(names, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  const deleted = searchParams?.deleted === '1';

  type Pill = { label: string; count?: number; params: LeadListParams; active: boolean };
  const stageLinks: Pill[] = [
    {
      label: 'All',
      count: counts.total,
      params: { ...params, status: undefined, subscribed: undefined },
      active: !params.status && params.subscribed === undefined,
    },
    ...PIPELINE_STATUSES.map((s) => ({
      label: STAGE_LABELS[s],
      count: stageCount[s],
      params: { ...params, status: s, subscribed: undefined },
      active: params.status === s,
    })),
    {
      label: 'Unsubscribed',
      count: counts.unsubscribed,
      params: { ...params, status: undefined, subscribed: false },
      active: params.subscribed === false,
    },
  ];
  const viewLinks: Pill[] = [
    { label: 'Working list', params: { ...params, view: 'active' }, active: params.view === 'active' },
    { label: 'Archived', count: counts.archived, params: { ...params, view: 'archived' }, active: params.view === 'archived' },
  ];
  const responseLine = [
    {
      label: 'Waiting for a first reply',
      value: String(response.waiting),
      hint: response.waitingOverHour > 0 ? `${response.waitingOverHour} over an hour` : 'none over an hour',
      tone: response.waitingOverHour > 0 ? 'bg-red-100 text-red-900' : response.waiting > 0 ? 'bg-amber-100 text-amber-900' : 'bg-green-100 text-green-900',
    },
    {
      label: 'Typical first reply, 30 days',
      value: response.medianResponseMs === null ? '—' : formatDuration(response.medianResponseMs),
      hint: `${response.responded30d} answered by a person`,
      tone: 'bg-slate-100 text-slate-900',
    },
    {
      label: 'Answered within an hour',
      value: response.withinHourPct === null ? '—' : `${response.withinHourPct}%`,
      hint: 'last 30 days',
      tone: 'bg-slate-100 text-slate-900',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <div className="flex gap-2">
          <a
            href="/admin/leads/export"
            className="border border-navy-900 text-navy-900 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-50"
          >
            Download CSV
          </a>
          <Link
            href="/admin/leads/new"
            className="bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy-800"
          >
            + Add lead manually
          </Link>
        </div>
      </div>

      {deleted ? (
        <div className="rounded-lg bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800">
          Lead deleted.
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" data-testid="response-line">
        {responseLine.map((r) => (
          <div key={r.label} className={`rounded-lg px-3 py-2 flex items-baseline gap-2 ${r.tone}`}>
            <span className="text-xl font-bold">{r.value}</span>
            <span className="text-xs leading-tight">
              {r.label}
              <span className="block opacity-70">{r.hint}</span>
            </span>
          </div>
        ))}
      </div>

      <form method="get" action="/admin" className="flex gap-2" role="search">
        {params.status ? <input type="hidden" name="status" value={params.status} /> : null}
        {params.view === 'archived' ? <input type="hidden" name="view" value="archived" /> : null}
        {params.subscribed === false ? <input type="hidden" name="subscribed" value="no" /> : null}
        <select
          name="owner"
          defaultValue={params.owner ?? ''}
          aria-label="Went to"
          data-testid="went-to-filter"
          className="border border-slate-300 rounded-lg px-2 py-2 text-sm bg-white"
        >
          <option value="">Went to: anyone</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="none">Nobody</option>
        </select>
        <input
          type="search"
          name="q"
          defaultValue={params.q ?? ''}
          placeholder="Search by name, email or phone"
          aria-label="Search leads"
          className="flex-1 max-w-md border border-slate-300 rounded-lg px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="bg-navy-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy-800"
        >
          Search
        </button>
        {params.q ? (
          <Link
            href={leadListHref({ ...params, q: undefined })}
            className="px-3 py-2 text-sm text-slate-600 hover:underline"
          >
            Clear
          </Link>
        ) : null}
      </form>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {stageLinks.map((f) => (
          <FilterPill key={f.label} label={f.label} count={f.count} href={leadListHref(f.params)} active={f.active} />
        ))}
        <span className="mx-2 text-slate-300">|</span>
        {viewLinks.map((f) => (
          <FilterPill key={f.label} label={f.label} count={f.count} href={leadListHref(f.params)} active={f.active} />
        ))}
      </div>

      {leads.length === 0 ? (
        <div className="bg-white rounded-lg border border-slate-200 p-8 text-center text-slate-500">
          {params.q ? `No leads match "${params.q}".` : 'No leads match this filter.'}
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-slate-200 overflow-x-auto">
          {/* Jim 2026-12-17: the table ran off the right side at normal zoom (1,290 px in a
              1,118 px box). Tighter cells, an address that may break, Subscribed as a tick and
              short dates bring it inside. On a window 1,280 px wide or more an address and a
              name stay on one line; narrower than that they wrap before the table scrolls. */}
          <table className="w-full text-sm min-w-[860px]" data-testid="leads-table">
            <thead className="bg-slate-100 text-left text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-2 py-2">Name</th>
                <th className="px-2 py-2">Email / Phone</th>
                <th className="px-2 py-2">Interest</th>
                <th className="px-2 py-2">Source</th>
                <th className="px-2 py-2">Went to</th>
                <th className="px-2 py-2">What they did</th>
                <th className="px-2 py-2">Status</th>
                <th className="px-2 py-2 text-center" title="Subscribed to the weekly email">
                  Sub.
                </th>
                <th className="px-2 py-2">Reply</th>
                <th className="px-2 py-2 leading-tight">Last contact</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id} className="border-t border-slate-100 hover:bg-slate-50 align-top">
                  <td className="px-2 py-2">
                    <Link href={`/admin/leads/${l.id}`} className="text-sky-700 hover:underline font-medium">
                      {l.name}
                      {l.soft && (
                        <span className="ml-1.5 text-[11px] bg-slate-200 text-slate-700 rounded px-1.5 py-0.5 align-middle" data-testid="lead-soft-chip">
                          Soft
                        </span>
                      )}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {centralDate(l.createdAt)}
                      {l.junkAt ? ' · junk, archived' : l.archivedAt ? ' · archived' : ''}
                    </div>
                  </td>
                  <td className="px-2 py-2 text-slate-600 xl:min-w-[13rem] max-w-[15rem] [overflow-wrap:anywhere]">
                    <div>{l.email ?? <span className="text-slate-400">no email</span>}</div>
                    <div className="text-xs text-slate-500 whitespace-nowrap">{showPhone(l.phone, '—')}</div>
                  </td>
                  <td className="px-2 py-2 text-slate-600">{l.flightInterest ? flightInterestLabel(l.flightInterest) : '—'}</td>
                  <td className="px-2 py-2 text-slate-600">
                    {l.source}
                    {(() => {
                      const ch = attributionLabel(l.attribution as Record<string, string> | null);
                      return ch !== 'Unknown' ? (
                        <span className="block text-xs text-slate-400">{ch}</span>
                      ) : null;
                    })()}
                  </td>
                  <td className="px-2 py-2 xl:whitespace-nowrap" data-testid="went-to">
                    {l.ownerId && names.get(l.ownerId) ? (
                      <span className="font-medium text-navy-900">{names.get(l.ownerId)}</span>
                    ) : (
                      <span className="text-slate-400">Nobody</span>
                    )}
                  </td>
                  <td className="px-2 py-2 min-w-[9rem] max-w-[18rem]" data-testid="what-they-did">
                    <FollowThroughCell lead={l} note={notes.get(l.id) ?? null} />
                  </td>
                  <td className="px-2 py-2">
                    <span
                      className={`inline-block rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap ${statusBadgeClass(l.status)}`}
                      data-testid="lead-status-chip"
                    >
                      {(STAGE_LABELS as Record<string, string>)[l.status] ?? l.status}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-center" data-testid="lead-subscribed">
                    {/* Jim: "that takes a solid inch and a quarter on my screen. It'd be okay if it
                        was just like a check". The word is still there for a screen reader and on hover. */}
                    <span
                      title={subscriptionLabel(l)}
                      className={l.unsubscribed ? 'text-xs font-medium text-slate-500' : 'text-base leading-none font-bold text-green-700'}
                    >
                      <span aria-hidden="true">{l.unsubscribed ? 'No' : '✓'}</span>
                      <span className="sr-only">{subscriptionLabel(l)}</span>
                    </span>
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    <ResponseCell lead={l} />
                  </td>
                  <td className="px-2 py-2 text-slate-500 whitespace-nowrap">
                    {l.lastContactedAt ? centralDateBrief(l.lastContactedAt) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FilterPill({ label, count, href, active }: { label: string; count?: number; href: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={`px-3 py-1 rounded-full border ${
        active
          ? 'bg-navy-900 text-white border-navy-900'
          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
      }`}
    >
      {label}
      {count === undefined ? null : <span className={`ml-1.5 text-xs ${active ? 'text-slate-300' : 'text-slate-500'}`}>{count}</span>}
    </Link>
  );
}

function FollowThroughCell({
  lead,
  note,
}: {
  lead: { status: string; firstContactedAt: Date | null; followUpAt: Date | null };
  note: { authorName: string; body: string } | null;
}) {
  const did = whatTheyDid({ status: lead.status, firstContactedAt: lead.firstContactedAt, lastNote: note });
  // Jim 2026-12-02: a follow-up reminder set on the reached-out page shows here,
  // red once its time has come.
  const f = followUpState(lead.followUpAt, new Date());
  const followUp =
    f.kind === 'none' ? null : (
      <span
        data-testid="lead-follow-up"
        className={`block text-xs ${f.kind === 'due' ? 'font-semibold text-red-700' : 'text-sky-800'}`}
      >
        {f.kind === 'due' ? `Follow-up was due ${f.words}` : `Follow up ${f.words}`}
      </span>
    );
  if (!did.done) {
    return (
      <>
        <span className="text-xs text-slate-400">{did.text}</span>
        {followUp}
      </>
    );
  }
  return (
    <span className="text-xs text-slate-700">
      {did.text}
      {did.who ? <span className="block text-slate-400">{did.who}</span> : null}
      {followUp}
    </span>
  );
}

function ResponseCell({ lead }: { lead: (typeof import('@/lib/db/schema'))['leads']['$inferSelect'] }) {
  const s = responseState(lead);
  if (s.kind === 'responded') {
    return (
      <span className={`text-xs font-medium ${s.slow ? 'text-amber-700' : 'text-green-700'}`}>
        {formatDuration(s.ms)}
      </span>
    );
  }
  if (s.kind === 'waiting') {
    // Nobody has answered yet: the running time, bold, and red once it is over an hour.
    return (
      <span className={`text-xs font-bold ${s.slow ? 'text-red-700' : 'text-slate-800'}`} data-testid="lead-waiting">
        {formatDuration(s.ms)}
        <span className="block text-[11px] font-medium">waiting</span>
      </span>
    );
  }
  return <span className="text-xs text-slate-400">—</span>;
}
