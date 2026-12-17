/**
 * The 60-second copy of what the assistants read, kept where every part of the site sees
 * the same one.
 *
 * It used to be a variable inside `lib/botKnowledge.ts`. The site is built as several
 * bundles and each can hold its own copy of that file, so "clear the copy" from the
 * Open-and-edit page cleared a different variable from the one the chat was reading:
 * measured on the live site 2026-12-17, an edit took up to a minute to reach the chat while
 * a typed note, a switch-off and a delete were immediate. `globalThis` is one object for the
 * whole server process, whichever bundle asks.
 */
const KEY = '__gftKnowledgeCache';

type Slot<T> = { at: number; value: T };
type Holder = { [KEY]?: Slot<unknown> | null };

const holder = globalThis as Holder;

/** The kept value if it is younger than `maxAgeMs`, else null. */
export function readKnowledgeCache<T>(now: number, maxAgeMs: number): T | null {
  const slot = holder[KEY];
  return slot && now - slot.at < maxAgeMs ? (slot.value as T) : null;
}

export function writeKnowledgeCache<T>(now: number, value: T): void {
  holder[KEY] = { at: now, value };
}

export function clearKnowledgeCache(): void {
  holder[KEY] = null;
}
