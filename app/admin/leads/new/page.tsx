import { createManualLeadAction } from '@/app/admin/actions';
import { FLIGHT_INTERESTS } from '@/lib/constants';
import { PhoneInput } from '@/components/PhoneInput';
import { PHONE_PLACEHOLDER, PHONE_TYPED_PATTERN } from '@/lib/phoneTyping';
import { getSessionFromCookies } from '@/lib/auth';
import { giveToOptions } from '@/lib/manualLead';
import { loadRotation, rotationDay } from '@/lib/rotationStore';

export const dynamic = 'force-dynamic';

export default async function NewLeadPage() {
  // Jim 2026-12-16: a typed lead can be given to someone on the On call list.
  const [session, rotation] = await Promise.all([
    getSessionFromCookies(),
    loadRotation(rotationDay(new Date())).catch(() => null),
  ]);
  const giveTo = giveToOptions(rotation?.people ?? [], session ? { id: session.uid, name: session.name } : null);
  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold mb-2">Add lead manually</h1>
      <p className="text-slate-600 mb-6 text-sm">
        Use this when someone calls in or walks up. They&rsquo;ll be added to the weekly follow-up cadence
        like any web lead (unless you mark them <em>contacted</em> or <em>converted</em>).
      </p>

      <form action={createManualLeadAction} className="space-y-4 bg-white rounded-lg border border-slate-200 p-6">
        <Field label="Full name *" name="name" required />
        <Field label="Email *" name="email" type="email" required />
        <div>
          <label htmlFor="phone" className="block text-sm font-medium mb-1">Phone</label>
          <PhoneInput
            id="phone"
            name="phone"
            pattern={PHONE_TYPED_PATTERN}
            placeholder={PHONE_PLACEHOLDER}
            title="Ten digits. The brackets and the dash are added for you."
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
          <p className="mt-1 text-xs text-slate-500">
            Ten digits. The brackets and the dash are added for you. Leave it empty if they gave no number.
          </p>
        </div>

        <div>
          <label htmlFor="flightInterest" className="block text-sm font-medium mb-1">Interested in</label>
          <select id="flightInterest" name="flightInterest" className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm">
            <option value="">Select…</option>
            {FLIGHT_INTERESTS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Preferred contact</label>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="preferredContact" value="phone" defaultChecked />
              Phone
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="preferredContact" value="email" />
              Email
            </label>
          </div>
        </div>

        <div>
          <label htmlFor="message" className="block text-sm font-medium mb-1">Notes</label>
          <textarea
            id="message"
            name="message"
            rows={4}
            placeholder="What they asked about, when they called, etc."
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="giveTo" className="block text-sm font-medium mb-1">Who gets this lead?</label>
          <select
            id="giveTo"
            name="giveTo"
            defaultValue=""
            data-testid="give-to"
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
          >
            {giveTo.map((o) => (
              <option key={o.value || 'me'} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            Pick someone on the On call list to give it to them: they get the lead email. It does not use their turn.
          </p>
        </div>

        <button
          type="submit"
          className="bg-navy-900 text-white px-5 py-2 rounded-lg font-medium hover:bg-navy-800"
        >
          Add lead
        </button>
      </form>
    </div>
  );
}

function Field({
  label,
  name,
  type = 'text',
  required,
  pattern,
  placeholder,
  hint,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  pattern?: string;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-medium mb-1">{label}</label>
      <input
        id={name}
        name={name}
        type={type}
        required={required}
        pattern={pattern}
        placeholder={placeholder}
        title={hint}
        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
      />
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
