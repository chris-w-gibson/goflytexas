import { describe, expect, it, vi } from 'vitest';
import type { Lead } from '../db/schema';
import { sendDueFollowUps, type FollowUpSweepDeps } from '../followUpSweep';

const NOW = new Date('2026-12-03T19:17:00Z'); // the 1:17 PM Central run
const TWO_PM = new Date('2026-12-03T20:00:00Z');
const mark = { id: 'user-mark', name: 'Mark King', email: 'mark@example.com' };
const lead = (id: string, over: Partial<Lead> = {}) =>
  ({ id, name: `Lead ${id}`, followUpAt: TWO_PM, followUpSetBy: 'Mark King', ownerId: mark.id, ...over }) as unknown as Lead;

function deps(leads: Lead[], over: Partial<FollowUpSweepDeps> = {}) {
  const d = {
    due: vi.fn(async (_until: Date) => leads),
    claim: vi.fn(async (_id: string, _at: Date, _now: Date) => true),
    release: vi.fn(async (_id: string, _claimedAt: Date) => undefined),
    owner: vi.fn(async (_lead: Lead) => mark),
    lastNote: vi.fn(async (_leadId: string) => ({ authorName: 'Mark King', body: 'Left off: call back Thursday' })),
    send: vi.fn(async (_lead: Lead, _opts: unknown) => undefined),
  };
  // Overrides are stand-ins too; the mocks keep their own type so a test can read what they were called with.
  return Object.assign(d, over) as typeof d;
}
const run = (d: ReturnType<typeof deps>) => sendDueFollowUps(NOW, d as unknown as FollowUpSweepDeps);

// Jim 2026-12-02: the follow-up reminder. The sweep runs hourly.
describe('sending the reminders whose time has come', () => {
  it('asks for what is due within the hour and sends each to its owner with where it stood', async () => {
    const d = deps([lead('a')]);
    expect(await run(d)).toEqual({ considered: 1, sent: 1, failed: 0, errors: [] });
    expect(d.due.mock.calls[0][0].toISOString()).toBe('2026-12-03T20:17:00.000Z');
    expect(d.claim).toHaveBeenCalledWith('a', TWO_PM, NOW);
    expect(d.send).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), {
      when: 'Thu, Dec 3, 2:00 PM',
      owner: mark,
      setBy: 'Mark King',
      lastNote: { authorName: 'Mark King', body: 'Left off: call back Thursday' },
    });
    expect(d.release).not.toHaveBeenCalled();
  });

  it('sends nothing for a reminder another run already took', async () => {
    const d = deps([lead('a'), lead('b')], { claim: vi.fn(async (id: string) => id === 'b') });
    expect(await run(d)).toMatchObject({ considered: 2, sent: 1 });
    expect(d.send).toHaveBeenCalledTimes(1);
    expect(d.send.mock.calls[0][0]).toMatchObject({ id: 'b' });
  });

  it('puts a reminder back when its email fails, and carries on with the rest', async () => {
    const send = vi.fn(async (l: Lead) => {
      if (l.id === 'a') throw new Error('mail is down');
    });
    const d = deps([lead('a'), lead('b')], { send });
    expect(await run(d)).toEqual({
      considered: 2,
      sent: 1,
      failed: 1,
      errors: [{ leadId: 'a', error: 'mail is down' }],
    });
    expect(d.release).toHaveBeenCalledTimes(1);
    expect(d.release).toHaveBeenCalledWith('a', NOW);
  });

  it('still sends when the owner or the last note cannot be read', async () => {
    const d = deps([lead('a')], {
      owner: vi.fn(async () => {
        throw new Error('db');
      }),
      lastNote: vi.fn(async () => {
        throw new Error('db');
      }),
    });
    expect(await run(d)).toMatchObject({ sent: 1, failed: 0 });
    expect(d.send).toHaveBeenCalledWith(expect.anything(), { when: 'Thu, Dec 3, 2:00 PM', owner: null, setBy: 'Mark King', lastNote: null });
  });

  it('does nothing when nothing is due', async () => {
    const d = deps([]);
    expect(await run(d)).toEqual({ considered: 0, sent: 0, failed: 0, errors: [] });
    expect(d.claim).not.toHaveBeenCalled();
  });
});
