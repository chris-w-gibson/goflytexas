import { asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { getSessionFromCookies } from '@/lib/auth';
import { InviteForm } from './InviteForm';
import { ResetButton } from './ResetButton';
import { CellBox } from './CellBox';
import { renameUserAction, sendPasswordResetAction, toggleUserDisabledAction } from './actions';
import { formatPhoneDisplay } from '@/lib/voice/phone';
import { centralDay } from '@/lib/centralTime';
import { parseOutcome, resetNotice } from '@/lib/passwordResetNotice';
import { NAME_MAX, parseRenameOutcome, renameNotice } from '@/lib/userName';

export const dynamic = 'force-dynamic';

export default async function UsersPage({
  searchParams,
}: {
  searchParams: { reset?: string; renamed?: string; outcome?: string };
}) {
  const session = await getSessionFromCookies();
  const allUsers = await db.select().from(users).orderBy(asc(users.createdAt));

  if (session?.role !== 'admin') {
    return (
      <p className="text-slate-600 text-sm">
        Only admins can manage users. Ask an admin for access.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        {/* Jim 2026-12-17: the three paragraphs that explained this page came off ("I don't
            think we need that"). The cell box still says "Saved" when it is left. */}
        <h1 className="text-2xl font-bold">Users</h1>
      </div>

      <InviteForm />

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {allUsers.map((u) => {
          const isSelf = u.id === session.uid;
          const outcome = searchParams.reset === u.id ? parseOutcome(searchParams.outcome) : null;
          const notice = outcome ? resetNotice(outcome, u.email) : null;
          const renamed = searchParams.renamed === u.id ? parseRenameOutcome(searchParams.outcome) : null;
          const renameSaid = renamed ? renameNotice(renamed, u.name) : null;
          return (
            <div key={u.id} className="p-4 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[220px]">
                <p className="font-medium text-navy-900">
                  {u.name}
                  {isSelf && <span className="text-xs text-slate-400"> (you)</span>}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {u.email} · {u.role}
                  {u.mustChangePassword ? ' · temp password pending' : ''}
                  {u.lastLoginAt
                    ? ` · last login ${centralDay(u.lastLoginAt)}`
                    : ' · never logged in'}
                </p>
                <details className="mt-1 text-xs" data-testid="user-rename" open={renamed === 'empty' || renamed === 'long'}>
                  <summary className="cursor-pointer text-sky-700 hover:underline select-none w-fit">Change name</summary>
                  <form action={renameUserAction} className="mt-1.5 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={u.id} />
                    <input
                      type="text"
                      name="name"
                      defaultValue={u.name}
                      required
                      maxLength={NAME_MAX}
                      autoComplete="off"
                      aria-label={`Name for ${u.name}`}
                      className="w-56 max-w-full border border-slate-300 rounded-lg px-2 py-1 text-sm"
                    />
                    <button type="submit" className="border border-slate-300 rounded-lg px-2 py-1 hover:bg-slate-50">
                      Save name
                    </button>
                  </form>
                </details>
              </div>
              <CellBox userId={u.id} name={u.name} saved={formatPhoneDisplay(u.phone) ?? ''} />
              <div className="flex items-center gap-2">
                <span
                  className={`text-xs px-2 py-1 rounded-full ${
                    u.disabled
                      ? 'bg-red-100 text-red-700'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {u.disabled ? 'Disabled' : 'Active'}
                </span>
                {!u.disabled && (
                  <form action={sendPasswordResetAction}>
                    <input type="hidden" name="id" value={u.id} />
                    <ResetButton />
                  </form>
                )}
                {!isSelf && (
                  <form action={toggleUserDisabledAction}>
                    <input type="hidden" name="id" value={u.id} />
                    <input type="hidden" name="disable" value={String(!u.disabled)} />
                    <button
                      type="submit"
                      className={`text-xs border rounded-lg px-2 py-1 ${
                        u.disabled
                          ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          : 'border-red-200 text-red-600 hover:bg-red-50'
                      }`}
                    >
                      {u.disabled ? 'Re-enable' : 'Disable'}
                    </button>
                  </form>
                )}
              </div>
              {renameSaid && (
                <p
                  role="status"
                  data-testid="rename-notice"
                  className={`basis-full text-xs ${renameSaid.tone === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}
                >
                  {renameSaid.text}
                </p>
              )}
              {notice && (
                <p
                  role="status"
                  data-testid="reset-notice"
                  className={`basis-full text-xs ${
                    notice.tone === 'ok'
                      ? 'text-emerald-700'
                      : notice.tone === 'hold'
                        ? 'text-amber-700'
                        : 'text-red-600'
                  }`}
                >
                  {notice.text}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
