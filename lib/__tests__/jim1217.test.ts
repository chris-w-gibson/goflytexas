import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lead } from '@/lib/db/schema';

const send = vi.fn(async (_mail: { html: string; subject: string; to: string | string[] }) => ({ error: null }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

import { centralDateBrief } from '../centralTime';
import { sendAdminNotification } from '../email';
import { handOverCode, handOverPlan, handOverWords, HAND_OVER_CODES } from '../handOver';
import {
  PIPELINE_STATUSES,
  STATUS_LABELS,
  WEEKLY_EMAIL_STATUSES,
  leadListHref,
  parseLeadListParams,
  statusBadgeClass,
  statusLabel,
} from '../leadFilters';
import { READY_LABEL, readyWords } from '../media/rules';
import { ackDone } from '../outcomes';
import { whatTheyDid } from '../rotation';
import { checkName, NAME_MAX, parseRenameOutcome, renameNotice, RENAME_OUTCOMES } from '../userName';

const src = (path: string) => readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8');

// Jim's call, 2026-12-17 (docs/meetings/requirements/call-jim_2026-12-17.md).

describe('GFT-1217-04: one status control, with Gave up', () => {
  it('offers New, Contacted, Converted (booked) and Gave up, in that order', () => {
    expect(PIPELINE_STATUSES.map((s) => STATUS_LABELS[s])).toEqual(['New', 'Contacted', 'Converted (booked)', 'Gave up']);
  });

  it('prints a status as words, and an old value as it is stored', () => {
    expect([statusLabel('gave_up'), statusLabel('converted'), statusLabel('unsubscribed')]).toEqual([
      'Gave up',
      'Converted (booked)',
      'unsubscribed',
    ]);
    expect(statusBadgeClass('gave_up')).not.toBe(statusBadgeClass('something else'));
  });

  it('can be filtered on from the list, and the link round-trips', () => {
    expect(parseLeadListParams({ status: 'gave_up' })).toEqual({ view: 'active', status: 'gave_up' });
    expect(leadListHref({ view: 'active', status: 'gave_up' })).toBe('/admin?status=gave_up');
  });

  it('says what was saved, and when nothing changed', () => {
    expect(ackDone('status-gave_up')?.tone).toBe('ok');
    expect(ackDone('status-same')?.text).toBe('That is already the status. Nothing changed.');
  });

  it('leads the "what they did" line, as Converted does', () => {
    expect(whatTheyDid({ status: 'gave_up', firstContactedAt: new Date(0), lastNote: null }).text).toBe('Gave up');
    const note = { authorName: 'Trent Wilcox', body: 'Called five times and texted' };
    expect(whatTheyDid({ status: 'gave_up', firstContactedAt: new Date(0), lastNote: note })).toEqual({
      text: 'Gave up. Called five times and texted',
      who: 'Trent Wilcox',
      done: true,
    });
  });

  it('stops the weekly email to that lead (Chris, 2026-12-18)', () => {
    expect([...WEEKLY_EMAIL_STATUSES].sort()).toEqual(['contacted', 'new']);
    expect(src('lib/leads.ts')).toContain('inArray(leads.status, [...WEEKLY_EMAIL_STATUSES])');
  });

  it('says so when the status is saved, and only for Gave up', () => {
    expect(ackDone('status-gave_up')?.text).toBe(
      'Saved. The status is Gave up. The weekly email to them has stopped.',
    );
    expect(ackDone('status-contacted')?.text).not.toMatch(/weekly/i);
    expect(ackDone('status-new')?.text).not.toMatch(/weekly/i);
  });

  it('the lead sheet has the one control and no "Mark contacted" button', () => {
    const sheet = src('app/admin/leads/[id]/page.tsx');
    expect(sheet).toContain('data-testid="lead-status"');
    expect(sheet).toContain('Save status');
    expect(sheet).not.toContain('Mark contacted');
    expect(sheet).not.toContain('markContactedAction');
    expect(sheet.match(/action=\{updateStatusAction\}/g)).toHaveLength(1);
    expect(src('app/admin/actions.ts')).not.toContain('markContactedAction');
  });

  it('a status picked is a person working the lead; Contacted is also a touch just now', () => {
    const store = src('lib/leads.ts');
    expect(store).toContain("const humanTouch = status !== 'new';");
    expect(store).toContain("...(status === 'contacted' ? { lastContactedAt: now } : {}),");
  });

  it('the migration adds the value and nothing else', () => {
    const sql = src('drizzle/0024_lead_gave_up.sql').split('\n').filter((l) => l.trim() && !l.startsWith('--'));
    expect(sql).toEqual(["alter type lead_status add value if not exists 'gave_up';"]);
  });
});

describe('GFT-1217-05: handing a lead to someone emails them', () => {
  const kristin = { id: 'u-kristin', name: 'Kristin Mader', inRotation: true };
  const jim = { id: 'u-jim', name: 'Jim Malone', inRotation: false };

  it('emails the person it is handed to', () => {
    const plan = handOverPlan({ currentOwnerId: 'u-trent', next: kristin, byUserId: 'u-trent' });
    expect(plan).toEqual({ kind: 'person', person: kristin, email: true });
    expect(handOverCode(plan, true)).toBe('emailed');
    expect(handOverCode(plan, false)).toBe('email-failed');
  });

  it('does not email someone who hands it to themselves', () => {
    const plan = handOverPlan({ currentOwnerId: null, next: kristin, byUserId: 'u-kristin' });
    expect(plan).toEqual({ kind: 'person', person: kristin, email: false, why: 'self' });
    expect(handOverCode(plan, false)).toBe('self');
  });

  it('does not email someone who is not on the On call list, and says so', () => {
    const plan = handOverPlan({ currentOwnerId: 'u-trent', next: jim, byUserId: 'u-trent' });
    expect(plan).toEqual({ kind: 'person', person: jim, email: false, why: 'not-on-call' });
    expect(handOverWords(handOverCode(plan, false), 'Jim Malone')?.text).toContain('No email was sent: Jim Malone is not on the On call list');
  });

  it('writes nothing when the lead already sits there, and takes a lead back to nobody', () => {
    expect(handOverPlan({ currentOwnerId: 'u-kristin', next: kristin, byUserId: 'u-trent' })).toEqual({ kind: 'same' });
    expect(handOverPlan({ currentOwnerId: null, next: null, byUserId: 'u-trent' })).toEqual({ kind: 'same' });
    expect(handOverPlan({ currentOwnerId: 'u-kristin', next: null, byUserId: 'u-trent' })).toEqual({ kind: 'nobody' });
  });

  it('has a line for every code, and none for anything else', () => {
    for (const code of HAND_OVER_CODES) expect(handOverWords(code, 'Kristin Mader')?.text.length).toBeGreaterThan(10);
    expect(handOverWords('email-failed', 'Kristin Mader')).toEqual({
      tone: 'bad',
      text: 'Handed to Kristin Mader, but the email to them did not go. Tell them yourself.',
    });
    expect([handOverWords(undefined, 'x'), handOverWords('nope', 'x')]).toEqual([null, null]);
  });

  describe('the email', () => {
    const lead = {
      id: 'lead-1',
      name: 'Saksham Gupta',
      email: 'saksham@example.com',
      phone: '817-555-0142',
      flightInterest: 'discovery',
      preferredContact: 'phone',
      message: 'Wants a Saturday.',
      attribution: null,
      contactToken: 'tok-123',
      createdAt: new Date('2026-12-14T19:45:00Z'),
    } as unknown as Lead;
    const owner = { id: 'u-kristin', name: 'Kristin Mader', email: 'kristin@example.com' };
    const mail = () => send.mock.calls[0][0];

    beforeEach(() => {
      send.mockClear();
      process.env.RESEND_API_KEY = 'test';
      delete process.env.VOICE_CALLBACK;
    });

    it('says who handed it over, goes to that person alone, and carries where the lead stands', async () => {
      await sendAdminNotification(lead, {
        owner,
        handedBy: 'Trent Wilcox',
        lastNote: { authorName: 'Trent Wilcox', body: 'Left a voicemail <twice>' },
      });
      expect(mail().to).toEqual(['kristin@example.com']);
      expect(mail().subject).toBe('Lead handed to you · Saksham Gupta · (817) 555-0142 · Discovery Flight · to Kristin');
      expect(mail().html).toContain('Lead handed to you by Trent Wilcox');
      expect(mail().html).toContain('Where it stands');
      expect(mail().html).toContain('Left a voicemail &lt;twice&gt;');
      expect(mail().html).toContain('>Came in<');
      expect(mail().html).toContain('Wants a Saturday.');
      expect(mail().html).toContain('/ack?token=tok-123');
    });

    it('with no note yet, has no "Where it stands" row', async () => {
      await sendAdminNotification(lead, { owner, handedBy: 'Trent Wilcox', lastNote: null });
      expect(mail().html).not.toContain('Where it stands');
    });

    it('an ordinary lead email is what it was', async () => {
      await sendAdminNotification(lead, { owner });
      expect(mail().subject.startsWith('New lead · ')).toBe(true);
      expect(mail().html).toContain('Website lead');
      expect(mail().html).not.toContain('handed to you');
      expect(mail().html).toContain('>Submitted<');
    });
  });
});

describe('GFT-1217-03: Dashboard and Leads are one page', () => {
  it('the list lives at /admin and the old address sends people there with their filters', () => {
    expect(leadListHref({ view: 'active' })).toBe('/admin');
    expect(leadListHref({ view: 'archived', q: 'jack' })).toBe('/admin?q=jack&view=archived');
    const moved = src('app/admin/leads/page.tsx');
    expect(moved).toContain("redirect(s ? `/admin?${s}` : '/admin');");
  });

  it('the menu has Dashboard and no Leads', () => {
    const nav = src('app/admin/layout.tsx');
    expect(nav).toContain('<Link href="/admin" className="hover:text-white whitespace-nowrap">Dashboard</Link>');
    expect(nav).not.toMatch(/>Leads</);
  });

  it('the page is named Dashboard and shows Subscribed as a tick', () => {
    const page = src('app/admin/page.tsx');
    expect(page).toContain('<h1 className="text-2xl font-bold">Dashboard</h1>');
    expect(page).toContain('data-testid="leads-table"');
    expect(page).toContain("{l.unsubscribed ? 'No' : '✓'}");
    expect(page).not.toContain('Recent leads</h2>');
  });

  it('prints a short date for the narrow column', () => {
    const now = new Date('2026-12-18T12:00:00Z');
    expect(centralDateBrief(new Date('2026-12-18T03:30:00Z'), now)).toBe('12/17');
    expect(centralDateBrief(new Date('2025-11-02T18:00:00Z'), now)).toBe('11/2/25');
    expect(centralDateBrief('2026-01-01T05:59:00Z', now)).toBe('12/31/25');
  });
});

describe('GFT-1217-12: the Media mark says what it is ready for', () => {
  it('is called "Ready to post on social media" wherever it is printed', () => {
    expect(READY_LABEL).toBe('Ready to post on social media');
    expect(readyWords({ clearedToPost: true, clearedByName: 'Jim Malone' })).toBe('Ready to post on social media. Marked by Jim Malone.');
    for (const file of ['app/admin/media/page.tsx', 'app/admin/media/MediaUploader.tsx']) {
      expect(src(file)).toContain('{READY_LABEL}');
      expect(src(file)).not.toMatch(/Ready to\s+post\b(?! on social media)/);
    }
  });

  it('GFT-1217-11: the data fix unmarks only rows that carry no date of marking', () => {
    const sql = src('drizzle/0023_media_ready_only_marked.sql')
      .split('\n')
      .filter((l) => l.trim() && !l.startsWith('--'))
      .join(' ')
      .replace(/\s+/g, ' ');
    expect(sql).toBe(
      'update media_items set cleared_to_post = false, post_requested_at = null, post_requested_by_name = null, updated_at = now() where cleared_to_post and cleared_at is null;',
    );
  });

  it('GFT-1217-13: no consent tick on the uploader', () => {
    const uploader = src('app/admin/media/MediaUploader.tsx');
    expect(uploader.match(/type="checkbox"/g)).toHaveLength(1);
    expect(uploader).not.toMatch(/OK to post|has agreed|allowed to/i);
  });
});

describe('GFT-1217-15 and 16: the Users page', () => {
  it('carries no explaining paragraphs under its title', () => {
    const page = src('app/admin/users/page.tsx');
    expect(page).not.toContain('Who can sign in to this admin console');
    expect(page).not.toContain('Neither is');
    expect(page).not.toContain('marked as a test on Calls');
  });

  it('takes a name, tidied, and refuses an empty or over-long one', () => {
    expect(checkName('  Joe   Hernandez ')).toEqual({ ok: true, name: 'Joe Hernandez' });
    expect(checkName('   ')).toEqual({ ok: false, error: 'A name is needed.' });
    expect(checkName(null).ok).toBe(false);
    expect(checkName('x'.repeat(NAME_MAX)).ok).toBe(true);
    expect(checkName('x'.repeat(NAME_MAX + 1)).ok).toBe(false);
  });

  it('says what happened for every outcome', () => {
    for (const o of RENAME_OUTCOMES) expect(renameNotice(o, 'Joe Hernandez').text.length).toBeGreaterThan(10);
    expect(renameNotice('saved', 'Joe Hernandez').text.startsWith('Saved. The name is Joe Hernandez')).toBe(true);
    expect(renameNotice('empty', 'Joe').tone).toBe('bad');
    expect([parseRenameOutcome('saved'), parseRenameOutcome('sent'), parseRenameOutcome(undefined)]).toEqual(['saved', null, null]);
  });

  it('only an admin can change a name', () => {
    const actions = src('app/admin/users/actions.ts');
    const fn = actions.slice(actions.indexOf('export async function renameUserAction'));
    expect(fn.indexOf('await requireAdmin();')).toBeGreaterThan(0);
    expect(fn.indexOf('await requireAdmin();')).toBeLessThan(fn.indexOf('db.update(users)'));
  });
});
