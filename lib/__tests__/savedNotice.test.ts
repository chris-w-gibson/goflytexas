import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAVED_CODES, savedHref, savedNotice } from '../savedNotice';

// Jim 2026-12-02: he entered the on-call numbers, came back to the page and
// thought they had not saved. Every button on the two On call pages now comes
// back with a line saying what was saved, or that nothing was and why.

describe('the line after a save', () => {
  it('says saved for a save and not saved for a refusal', () => {
    expect(savedNotice('week-saved')).toEqual({ tone: 'ok', text: 'Saved. The usual week is stored.' });
    expect(savedNotice('no-days')?.tone).toBe('bad');
    for (const code of SAVED_CODES) {
      const n = savedNotice(code)!;
      expect(n.text.startsWith(n.tone === 'ok' ? 'Saved. ' : 'Not saved. '), code).toBe(true);
    }
  });

  it('is nothing for no code, an unknown code, or a name every object has', () => {
    expect([savedNotice(undefined), savedNotice(''), savedNotice('bogus'), savedNotice('toString'), savedNotice('constructor')]).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it('reads the first value when the address carries it twice', () => {
    expect(savedNotice(['day-saved', 'bogus'])?.text).toBe('Saved. That day has its own order.');
  });

  it('builds the address the action goes back to', () => {
    expect(savedHref('/admin/on-call', 'rotation-added')).toBe('/admin/on-call?saved=rotation-added');
  });
});

describe('the On call actions', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
  // The actions that answer in the form itself (the add-a-phone form prints its own line).
  const OWN_ANSWER = new Set(['addPersonAction']);

  it.each(['app/admin/on-call/actions.ts', 'app/admin/on-call/ring-order/actions.ts'])(
    'every button in %s comes back with a line, also when it saved nothing',
    (file) => {
      const src = read(file);
      const actions = Array.from(src.matchAll(/export async function (\w+Action)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g));
      expect(actions.length).toBeGreaterThan(2);
      for (const [, name, body] of actions) {
        if (OWN_ANSWER.has(name)) continue;
        // No bare `return;`: a button that does nothing must say so.
        expect(body, `${name} returns without a line`).not.toMatch(/\breturn;/);
        expect(body, `${name} never goes back with a line`).toMatch(/\bback\('/);
        for (const [, code] of Array.from(body.matchAll(/\bback\('([^']+)'\)/g))) {
          expect(savedNotice(code), `${name} uses the unknown code ${code}`).not.toBeNull();
        }
      }
    },
  );

  it.each(['app/admin/on-call/page.tsx', 'app/admin/on-call/ring-order/page.tsx'])('%s prints the line', (file) => {
    const src = read(file);
    expect(src).toContain('savedNotice(searchParams?.saved)');
    expect(src).toContain('data-testid="saved-notice"');
    // The pressed button is often far down the page (Save the usual week is at the foot of the
    // ring order): the line stays at the top of the window, or it is saved and still not seen.
    expect(src).toMatch(/data-testid="saved-notice"[\s\S]{0,200}sticky top-2/);
  });
});
