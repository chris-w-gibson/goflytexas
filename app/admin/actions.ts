'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  archiveLead,
  createLead,
  deleteLead,
  setSubscription,
  unarchiveLead,
  updateLeadStatus,
  type LeadStatus,
} from '@/lib/leads';
import { PIPELINE_STATUSES } from '@/lib/leadFilters';
import { manualLeadInputSchema, manualPreferredContact } from '@/lib/validation';
import { getSessionFromCookies, getUserById } from '@/lib/auth';
import { addLeadNote, latestLeadNote, setFollowUp } from '@/lib/leads';
import { handOverCode, handOverPlan } from '@/lib/handOver';
import { remindDone, remindNote, remindPlan } from '@/lib/followUpReminder';
import { clearLeadJunk, loadRotation, markLeadJunk, rotationDay, setLeadOwner } from '@/lib/rotationStore';
import { junkWords } from '@/lib/rotation';
import { giveToChoice } from '@/lib/manualLead';
import { sendAdminNotification } from '@/lib/email';
import { textLeadOwner } from '@/lib/leadText';
import { getLeadById } from '@/lib/leads';
import { callbackDeps } from '@/lib/voice/callbackDeps';
import { startCallback } from '@/lib/voice/callbackFlow';
import { callbackStaff } from '@/lib/voice/callbackStore';

// Subscription is no longer a status (Jim 2026-09-24) — it has its own toggle.
const VALID_STATUSES: readonly LeadStatus[] = PIPELINE_STATUSES;

function revalidateLead(id?: string) {
  revalidatePath('/admin');
  revalidatePath('/admin/leads');
  if (id) revalidatePath(`/admin/leads/${id}`);
}

export async function createManualLeadAction(formData: FormData) {
  const parsed = manualLeadInputSchema.safeParse({
    name: formData.get('name'),
    email: formData.get('email'),
    phone: formData.get('phone'),
    flightInterest: formData.get('flightInterest'),
    preferredContact: formData.get('preferredContact'),
    message: formData.get('message'),
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join(', '));
  }
  const data = parsed.data;
  // A lead someone typed in is theirs: they are the one talking to the person.
  // Or they give it to someone on the On call list (Jim 2026-12-16, Suggestions:
  // "we should be able to assign it to a member on the On Call list"). Either
  // way the rotation does not move: a typed lead uses nobody's turn.
  const session = await getSessionFromCookies();
  const now = new Date();
  const { people } = await loadRotation(rotationDay(now));
  const choice = giveToChoice(String(formData.get('giveTo') ?? ''), people, session?.uid ?? null);
  if (choice.kind === 'unknown') throw new Error('That person is not on the On call list');
  const ownerId = choice.kind === 'person' ? choice.person.id : session?.uid ?? null;
  const lead = await createLead({
    ...(ownerId ? { ownerId, assignedAt: now } : {}),
    name: data.name,
    email: data.email,
    phone: data.phone || null,
    flightInterest: data.flightInterest || null,
    preferredContact: manualPreferredContact(data.preferredContact, data.phone),
    message: data.message || null,
    source: 'manual',
  });
  if (choice.kind === 'person') {
    const typedBy = session?.name || session?.email || null;
    const owner = choice.person;
    await addLeadNote({
      leadId: lead.id,
      authorName: typedBy ?? 'Admin',
      body: `Typed in and given to ${owner.name}.`,
    });
    // The person it went to has not seen it: they get the lead email, like any lead.
    // A failed email must not lose the lead, which is already saved.
    try {
      await sendAdminNotification(lead, { owner, typedBy });
      void textLeadOwner(owner.id);
    } catch (err) {
      console.error('[leads] typed-in lead saved, but its email to the person it went to failed', err);
    }
  }
  revalidateLead();
  redirect('/admin');
}

/**
 * The one status control on the lead sheet (Jim 2026-12-17: "it should really just be like,
 * what is the status? Most recent status up there", with a drop-down). It replaced "Mark
 * contacted (now)" and "Set status": picking Contacted records the touch the button did.
 * The page comes back saying what was saved, or that nothing changed.
 */
export async function updateStatusAction(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  if (!id || !VALID_STATUSES.includes(status as LeadStatus)) {
    throw new Error('Invalid id or status');
  }
  const lead = await getLeadById(id);
  if (!lead) throw new Error('Lead not found');
  if (lead.status === status) redirect(`/admin/leads/${id}?saved=status-same#actions`);
  await updateLeadStatus(id, status as LeadStatus);
  revalidateLead(id);
  redirect(`/admin/leads/${id}?saved=status-${status}#actions`);
}

/**
 * Hand a lead to a named person, or to nobody (Jim 2026-11-22: "if somebody
 * just leaves one day, we can pick up right where they left off"). The hand-over
 * is written on the lead; the rotation does not move. Who is emailed: `handOverPlan`.
 */
export async function setOwnerAction(formData: FormData) {
  const session = await getSessionFromCookies();
  if (!session) throw new Error('Sign in to hand a lead over');
  const id = String(formData.get('id') ?? '');
  const ownerId = String(formData.get('ownerId') ?? '');
  if (!id) throw new Error('Missing id');
  const owner = ownerId ? await getUserById(ownerId) : undefined;
  if (ownerId && (!owner || owner.disabled)) throw new Error('That person cannot take leads');
  const lead = await getLeadById(id);
  if (!lead) throw new Error('Lead not found');
  const by = session.name || session.email;
  const plan = handOverPlan({
    currentOwnerId: lead.ownerId,
    next: owner ? { id: owner.id, name: owner.name, inRotation: owner.inRotation } : null,
    byUserId: session.uid,
  });
  if (plan.kind === 'same') redirect(`/admin/leads/${id}?handed=same`);
  // What the lead's own page said last, for "where it stands" in the email: read before the
  // hand-over note is written, or that note would be it.
  const lastNote = plan.kind === 'person' && plan.email ? await latestLeadNote(id) : undefined;
  await setLeadOwner(id, owner?.id ?? null);
  await addLeadNote({
    leadId: id,
    authorName: by,
    body: owner ? `Handed to ${owner.name}.` : 'Taken back: nobody holds this lead now.',
  });
  // Jim 2026-12-17: the person it was handed to gets the lead email, saying who handed it
  // over. The hand-over is already saved; an email that fails is said on the page.
  let emailSent = false;
  if (plan.kind === 'person' && plan.email && owner) {
    try {
      await sendAdminNotification(
        { ...lead, ownerId: owner.id },
        { owner: { id: owner.id, name: owner.name, email: owner.email }, handedBy: by, lastNote: lastNote ?? null },
      );
      emailSent = true;
      void textLeadOwner(owner.id);
    } catch (err) {
      console.error(`[leads] lead ${id} handed to ${owner.id}, but the email to them failed`, err);
    }
  }
  revalidateLead(id);
  redirect(`/admin/leads/${id}?handed=${handOverCode(plan, emailSent)}`);
}

/**
 * "Call through our line" on the lead sheet (Jim 2026-11-27). Rings the cell
 * saved for whoever is signed in; the customer is dialed only after that
 * person presses 1. The page comes back saying what happened.
 */
export async function callBackAction(formData: FormData) {
  const session = await getSessionFromCookies();
  if (!session) throw new Error('Sign in to place a call');
  const id = String(formData.get('id') ?? '');
  const lead = id ? await getLeadById(id) : undefined;
  if (!lead) throw new Error('Lead not found');
  const staff = await callbackStaff(session.uid);
  const r = await startCallback(callbackDeps(), { lead, staff });
  revalidatePath('/admin/calls');
  redirect(`/admin/leads/${lead.id}?callback=${r.ok ? 'placed' : r.why}`);
}

/** "Unsubscribe" / "Resubscribe" on the lead sheet — the flag, not the status. */
export async function setSubscriptionAction(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  const subscribed = String(formData.get('subscribed') ?? '');
  if (!id || (subscribed !== 'yes' && subscribed !== 'no')) {
    throw new Error('Invalid id or subscription');
  }
  await setSubscription(id, subscribed === 'yes');
  revalidateLead(id);
}

/** Settled contacts leave the working list; subscription untouched. */
export async function archiveLeadAction(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  if (!id) throw new Error('Missing id');
  await archiveLead(id);
  revalidateLead(id);
}

export async function unarchiveLeadAction(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  if (!id) throw new Error('Missing id');
  await unarchiveLead(id);
  revalidateLead(id);
}

/**
 * "Mark as junk" on the lead sheet (Jim 2026-12-16): someone selling something or
 * telemarketing. Archives the lead and gives the turn back to whoever it went to;
 * the page comes back saying what happened to the turn.
 */
export async function markJunkAction(formData: FormData) {
  const session = await getSessionFromCookies();
  const id = String(formData.get('id') ?? '');
  if (!id) throw new Error('Missing id');
  const r = await markLeadJunk(id);
  if (r.marked) {
    await addLeadNote({ leadId: id, authorName: session?.name || session?.email || 'Admin', body: junkWords(r.back) });
  }
  revalidateLead(id);
  redirect(`/admin/leads/${id}?junk=${r.marked ? r.back?.list ?? 'none' : 'already'}`);
}

/** "Not junk": the mark and the archive come off; a turn given back and not yet used is taken away again. */
export async function notJunkAction(formData: FormData) {
  const session = await getSessionFromCookies();
  const id = String(formData.get('id') ?? '');
  if (!id) throw new Error('Missing id');
  if (await clearLeadJunk(id)) {
    await addLeadNote({
      leadId: id,
      authorName: session?.name || session?.email || 'Admin',
      body: 'Not junk after all: the junk mark is off and the lead is back on the working list.',
    });
  }
  revalidateLead(id);
  redirect(`/admin/leads/${id}?junk=off`);
}

/**
 * The reminder box on the lead sheet (Trent 2026-12-16, Suggestions). Sets, moves or clears
 * the follow-up reminder without logging a touch; the lead gets a line saying so.
 */
export async function setReminderAction(formData: FormData) {
  const session = await getSessionFromCookies();
  const id = String(formData.get('id') ?? '');
  const lead = id ? await getLeadById(id) : undefined;
  if (!lead) throw new Error('Missing id');
  const clear = formData.get('press') === 'clear';
  const plan = remindPlan(clear ? '' : String(formData.get('remindAt') ?? ''), clear, new Date());
  const done = remindDone(plan, lead.followUpAt);
  const by = session?.name || session?.email || 'Admin';
  const at = plan.kind === 'set' ? plan.at : null;
  if (done === 'set' || done === 'moved' || done === 'cleared') {
    await setFollowUp(lead.id, at, by);
    const note = remindNote(done, at);
    if (note) await addLeadNote({ leadId: lead.id, authorName: by, body: note });
    revalidateLead(lead.id);
  }
  redirect(`/admin/leads/${lead.id}?remind=${done}#actions`);
}

/**
 * Delete for good — the fake leads the AI call bot made during testing, which
 * the team now mistakes for real ones (Jim 2026-09-24). The form carries an
 * explicit confirm box; without it nothing happens.
 */
export async function deleteLeadAction(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  if (!id) throw new Error('Missing id');
  if (formData.get('confirm') !== 'on') {
    throw new Error('Tick the confirm box to delete this lead');
  }
  await deleteLead(id);
  revalidateLead();
  redirect('/admin?deleted=1');
}
