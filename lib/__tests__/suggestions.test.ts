import { describe, expect, it } from 'vitest';
import {
  BODY_MAX,
  checkBody,
  checkPicture,
  checkReply,
  drawsInBrowser,
  MAX_PICTURE_BYTES,
  parseKind,
  parseView,
  pictureKey,
  REPLY_BODY_MAX,
  replyNoticeRecipients,
  showsIn,
  unseenReplies,
} from '../suggestions/rules';
import { suggestionRecipients } from '../email';

const MB = 1024 * 1024;

describe('checkBody', () => {
  it('keeps the text trimmed and refuses nothing or too much', () => {
    expect([checkBody('  The dates are a day off  '), checkBody(' x '), checkBody(null), checkBody('a'.repeat(BODY_MAX + 1))]).toEqual([
      { ok: true, body: 'The dates are a day off' },
      { ok: false, error: 'Write what you want changed, or what went wrong.' },
      { ok: false, error: 'Write what you want changed, or what went wrong.' },
      { ok: false, error: `That is over ${BODY_MAX} characters. Shorten it a little.` },
    ]);
  });
});

describe('checkPicture', () => {
  it('takes a photo or a screenshot, by type or by file name', () => {
    expect([
      checkPicture({ name: 'IMG_1.JPG', type: 'image/jpeg', size: 3 * MB }),
      checkPicture({ name: 'Screenshot.png', type: '', size: MB }),
      checkPicture({ name: 'IMG_2.HEIC', type: null, size: 2 * MB }),
    ]).toEqual([
      { ok: true, mime: 'image/jpeg', ext: 'jpg' },
      { ok: true, mime: 'image/png', ext: 'png' },
      { ok: true, mime: 'image/heic', ext: 'heic' },
    ]);
  });

  it('refuses another kind of file, an empty one and one over the limit', () => {
    expect([
      checkPicture({ name: 'notes.pdf', type: 'application/pdf', size: MB }),
      checkPicture({ name: 'clip.mov', type: 'video/quicktime', size: MB }),
      checkPicture({ name: 'a.png', type: 'image/png', size: 0 }),
      checkPicture({ name: 'a.png', type: 'image/png', size: MAX_PICTURE_BYTES + 1 }),
    ]).toEqual([
      { ok: false, error: 'The picture has to be a photo or a screenshot.' },
      { ok: false, error: 'The picture has to be a photo or a screenshot.' },
      { ok: false, error: 'That picture is empty.' },
      { ok: false, error: 'That picture is over 12 MB. Send a smaller one.' },
    ]);
  });
});

describe('the small rules', () => {
  it('names a picture by our id and the month, never by the file name', () => {
    expect(pictureKey('0b6f7c1e-0000-4000-8000-000000000001', 'jpg', new Date('2026-11-26T03:00:00Z'))).toBe(
      'suggestions/2026/11/0b6f7c1e-0000-4000-8000-000000000001.jpg',
    );
  });

  it('reads the kind and the view', () => {
    expect([parseKind('bug'), parseKind('suggestion'), parseKind('other'), parseView('all'), parseView(undefined)]).toEqual([
      'bug',
      'suggestion',
      null,
      'all',
      'open',
    ]);
  });

  it('draws what a browser can and links a HEIC', () => {
    expect([drawsInBrowser('image/png'), drawsInBrowser('image/heic'), drawsInBrowser(null)]).toEqual([true, false, false]);
  });

  it('mails nobody until addresses are set', () => {
    expect([suggestionRecipients({}), suggestionRecipients({ SUGGESTION_NOTIFY_EMAILS: 'a@x.co, b@x.co' })]).toEqual([
      [],
      ['a@x.co', 'b@x.co'],
    ]);
  });
});

// Chris 2026-12-16: answer a suggestion in the app, like EnviroLink, not in Teams.
describe('the conversation on a suggestion', () => {
  const jim = 'u-jim';
  const chris = 'u-chris';
  const at = (h: number) => new Date(Date.UTC(2026, 11, 16, h));
  const reply = (id: string, authorId: string | null, h: number) => ({ id, authorId, createdAt: at(h) });

  it('takes words, a picture, or both, and refuses nothing at all', () => {
    expect(checkReply('  It is live.  ', false)).toEqual({ ok: true, body: 'It is live.' });
    expect(checkReply('', true)).toEqual({ ok: true, body: '' });
    expect(checkReply('   ', false)).toEqual({ ok: false, error: 'Write a reply, or add a picture.' });
    expect(checkReply(undefined, false).ok).toBe(false);
    expect(checkReply('x'.repeat(REPLY_BODY_MAX + 1), false).ok).toBe(false);
  });

  it('is new to the person who sent the suggestion until they look', () => {
    const thread = [reply('a', chris, 10), reply('b', jim, 11), reply('c', chris, 12), reply('d', null, 13)];
    const ids = (seen: Date | null, viewer: string | null, author: string | null = jim) =>
      unseenReplies({ authorId: author, authorSeenAt: seen }, thread, viewer).map((r) => r.id);
    // never looked: everything someone else wrote, and never their own reply
    expect(ids(null, jim)).toEqual(['a', 'c', 'd']);
    // looked at 11:30: only what came after
    expect(ids(new Date(Date.UTC(2026, 11, 16, 11, 30)), jim)).toEqual(['c', 'd']);
    // looked after the last one: nothing
    expect(ids(at(14), jim)).toEqual([]);
  });

  it('is new to nobody else: not the one who answered, not a bystander, not the break-glass key', () => {
    const thread = [reply('a', chris, 10), reply('b', jim, 11)];
    const s = { authorId: jim, authorSeenAt: null };
    expect([unseenReplies(s, thread, chris), unseenReplies(s, thread, 'u-mark'), unseenReplies(s, thread, null)]).toEqual([[], [], []]);
    // the sender's account is gone: nobody has it as theirs
    expect(unseenReplies({ authorId: null, authorSeenAt: null }, thread, jim)).toEqual([]);
  });

  it('keeps a done one on the Open list while its sender has an unread answer', () => {
    expect([showsIn('open', 'open', 0), showsIn('open', 'done', 0), showsIn('open', 'done', 2), showsIn('all', 'done', 0)]).toEqual([
      true,
      false,
      true,
      true,
    ]);
  });

  it('mails a reply to the people who look after the hub, never to the one who wrote it', () => {
    const keepers = ['chris@example.com', 'Mark@Example.com'];
    expect(replyNoticeRecipients(keepers, 'jim@example.com')).toEqual(keepers);
    expect(replyNoticeRecipients(keepers, ' MARK@example.com ')).toEqual(['chris@example.com']);
    expect(replyNoticeRecipients(['chris@example.com'], 'chris@example.com')).toEqual([]);
    expect(replyNoticeRecipients([], null)).toEqual([]);
  });
});
