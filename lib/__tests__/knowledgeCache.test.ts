import { afterEach, describe, expect, it, vi } from 'vitest';

// Measured on the live site 2026-12-17: a change saved from the Open-and-edit page took up to
// a minute to reach the chat, because that page held its own copy of the file with the cache in it.
describe('the kept copy of what the assistants read', () => {
  afterEach(async () => {
    (await import('../knowledgeCache')).clearKnowledgeCache();
  });

  it('keeps a value for as long as asked, and no longer', async () => {
    const c = await import('../knowledgeCache');
    expect(c.readKnowledgeCache(1000, 60_000)).toBeNull();
    c.writeKnowledgeCache(1000, { text: 'rates' });
    expect(c.readKnowledgeCache(1000 + 59_999, 60_000)).toEqual({ text: 'rates' });
    expect(c.readKnowledgeCache(1000 + 60_000, 60_000)).toBeNull();
  });

  it('is one copy even when the file is loaded twice: clearing from one clears the other', async () => {
    const chatSide = await import('../knowledgeCache');
    vi.resetModules();
    const editPageSide = await import('../knowledgeCache');
    expect(editPageSide).not.toBe(chatSide); // two loads of the file, as two bundles would have

    chatSide.writeKnowledgeCache(1000, { text: 'Biscuit Seven' });
    expect(editPageSide.readKnowledgeCache(1001, 60_000)).toEqual({ text: 'Biscuit Seven' });
    editPageSide.clearKnowledgeCache();
    expect(chatSide.readKnowledgeCache(1002, 60_000)).toBeNull();
  });
});
