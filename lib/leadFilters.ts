// The leads list's query-string contract (Jim 2026-09-24, GFT Hub). The list is the Dashboard,
// `/admin`, since 2026-12-17; `/admin/leads?…` redirects there with the same filters:
//   ?status=new|contacted|converted|gave_up   pipeline stage
//   ?q=jack                          name / email / phone search
//   ?view=archived                    settled contacts (hidden by default)
//   ?subscribed=no                    unsubscribed, whatever their stage
//   ?owner=<user id>|none             who the lead went to (Jim 2026-11-22)
// Old links with ?status=unsubscribed keep working: they mean ?subscribed=no.

export const PIPELINE_STATUSES = ['new', 'contacted', 'converted', 'gave_up'] as const;
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];

/**
 * The status names people read, everywhere a status is printed or picked (the stored values
 * stay lower-case). "Gave up" (Jim 2026-12-17): the lead was tried and went nowhere. It is
 * not junk, which is for a call that was never a lead.
 */
export const STATUS_LABELS: Record<PipelineStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  converted: 'Converted (booked)',
  gave_up: 'Gave up',
};

/** A status as words; a value from before the list (the old 'unsubscribed') prints as it is stored. */
export function statusLabel(status: string): string {
  return (STATUS_LABELS as Record<string, string>)[status] ?? status;
}

/** The colours of the small status mark. */
export function statusBadgeClass(status: string): string {
  switch (status) {
    case 'new': return 'bg-sky-100 text-sky-900';
    case 'contacted': return 'bg-amber-100 text-amber-900';
    case 'converted': return 'bg-green-100 text-green-900';
    case 'gave_up': return 'bg-slate-300 text-slate-800';
    default: return 'bg-slate-100';
  }
}

/**
 * Which leads still get the weekly follow-up email, by status. Converted leads never did.
 * Gave up stops it too (Chris, 2026-12-18; on the 12/17 call Jim had only noted "it's gonna
 * keep sending them that email"). Setting the lead back to New or Contacted starts it again
 * where the schedule stands: the emails already sent are counted, none is sent twice.
 */
export const WEEKLY_EMAIL_STATUSES: readonly PipelineStatus[] = ['new', 'contacted'];

export type LeadListParams = {
  status?: PipelineStatus;
  q?: string;
  view: 'active' | 'archived';
  subscribed?: boolean;
  /** A user id, or 'none' for leads nobody holds. */
  owner?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RawParams = Record<string, string | string[] | undefined> | undefined;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export function parseLeadListParams(raw: RawParams): LeadListParams {
  const status = first(raw?.status);
  const q = (first(raw?.q) ?? '').trim().slice(0, 80);
  const view = first(raw?.view) === 'archived' ? 'archived' : 'active';
  const sub = first(raw?.subscribed);
  const out: LeadListParams = { view };
  if (status && (PIPELINE_STATUSES as readonly string[]).includes(status)) {
    out.status = status as PipelineStatus;
  } else if (status === 'unsubscribed') {
    out.subscribed = false;
  }
  if (q) out.q = q;
  if (sub === 'no') out.subscribed = false;
  if (sub === 'yes') out.subscribed = true;
  const owner = first(raw?.owner);
  if (owner && (owner === 'none' || UUID.test(owner))) out.owner = owner;
  return out;
}

/** Build the href for a filter link, keeping the other filters as they are. */
export function leadListHref(params: LeadListParams): string {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.q) qs.set('q', params.q);
  if (params.view === 'archived') qs.set('view', 'archived');
  if (params.subscribed === false) qs.set('subscribed', 'no');
  if (params.subscribed === true) qs.set('subscribed', 'yes');
  if (params.owner) qs.set('owner', params.owner);
  const s = qs.toString();
  return s ? `/admin?${s}` : '/admin';
}

export function subscriptionLabel(lead: { unsubscribed: boolean }): 'Subscribed' | 'Unsubscribed' {
  return lead.unsubscribed ? 'Unsubscribed' : 'Subscribed';
}

export function isArchived(lead: { archivedAt: Date | null }): boolean {
  return lead.archivedAt !== null && lead.archivedAt !== undefined;
}

/**
 * The digits to match a phone on, when the search is nothing but a phone number
 * (or the start of one): "(940) 905", "940-905-3090", "+1 940 905 3090". Null
 * for a name, an email, or fewer than three digits.
 */
export function phoneSearchDigits(q: string | undefined): string | null {
  const typed = (q ?? '').trim();
  if (!typed || !/^[\d\s().+-]+$/.test(typed)) return null;
  let digits = typed.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits.length >= 3 && digits.length <= 10 ? digits : null;
}
