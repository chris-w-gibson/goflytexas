import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGAL, SMS } from '../legal';

const read = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8');
const privacy = read('app/privacy/page.tsx');
const terms = read('app/terms/page.tsx');

// The texting registration is reviewed against these two pages. A reviewer
// who cannot find one of these lines rejects the campaign.
describe('what the text-message carriers look for', () => {
  it('the wording itself', () => {
    expect(SMS.noSharing).toMatch(/do not sell, rent or share your mobile number/);
    expect(SMS.noSharing).toMatch(/third parties or affiliates/);
    expect(SMS.rates).toBe('Message and data rates may apply.');
    expect(SMS.stop).toMatch(/Reply STOP/);
    expect(SMS.help).toMatch(/Reply HELP/);
    expect(SMS.help).toContain(LEGAL.phone);
    expect(SMS.help).toContain(LEGAL.email);
    expect(SMS.frequency).toMatch(/frequency varies/);
    expect(SMS.carriers).toMatch(/not liable for delayed or undelivered/);
  });

  it('the privacy policy says the mobile number is not shared, and how to stop and get help', () => {
    for (const line of ['SMS.noSharing', 'SMS.frequency', 'SMS.rates', 'SMS.stop', 'SMS.help']) {
      expect(privacy).toContain(`{${line}}`);
    }
    expect(privacy).toContain('href="/terms#text-messages"');
  });

  it('the terms carry the whole text-message section under an address a registration can point at', () => {
    expect(terms).toContain('<h2 id="text-messages">Text messages</h2>');
    for (const line of ['SMS.noSharing', 'SMS.frequency', 'SMS.rates', 'SMS.stop', 'SMS.help', 'SMS.carriers', 'SMS.notCondition']) {
      expect(terms).toContain(`{${line}}`);
    }
    expect(terms).toContain('href="/privacy"');
  });

  it('both pages name the business and how to reach it', () => {
    for (const page of [privacy, terms]) {
      expect(page).toContain('{LEGAL.businessName}');
      expect(page).toContain('{LEGAL.address}');
      expect(page).toContain('{LEGAL.phone}');
      expect(page).toContain('{LEGAL.email}');
    }
    expect(LEGAL.effective).toMatch(/^[A-Z][a-z]+ \d{1,2}, \d{4}$/);
  });

  it('both are linked from every page and listed for search engines', () => {
    const footer = read('components/Footer.tsx');
    expect(footer).toContain('href="/privacy"');
    expect(footer).toContain('href="/terms"');
    const sitemap = read('app/sitemap.ts');
    expect(sitemap).toContain("'/privacy'");
    expect(sitemap).toContain("'/terms'");
  });
});
