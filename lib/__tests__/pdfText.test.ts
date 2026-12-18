import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

// botKnowledge.ts reaches for the database when it is loaded; reading a file never does.
vi.mock('@/lib/db', () => ({ db: {} }));

import { extractText, UploadRefused } from '@/lib/botKnowledge';
import { PDF_NO_TEXT, PdfDomMatrixStandIn, readPdfText } from '@/lib/pdfText';

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));

/**
 * Jim, 2026-12-17: the class flyer's PDF dropped into the assistant's knowledge was refused
 * with "DOMMatrix is not defined". Both files here are real PDFs, read by the real reader.
 */
describe('reading a PDF dropped into the assistant\'s knowledge', () => {
  it('reads a two-page flyer with a picture and a drawn box, with no canvas DOMMatrix', async () => {
    const text = await readPdfText(fixture('ground-class-flyer.pdf'));
    // Production has no canvas package, so pdf.js must load with our stand-in and nothing
    // else. On this machine the package is installed; the stand-in being the one in place
    // is what shows it was not needed.
    expect((globalThis as { DOMMatrix?: unknown }).DOMMatrix).toBe(PdfDomMatrixStandIn);
    expect(text).toContain('Test Ground Class');
    expect(text).toContain('Cost: $123 per student. Seats: 8.');
    expect(text).toContain('Page two: to sign up, call the front desk.');
  });

  it('adds no page-marker lines of its own', async () => {
    const text = await readPdfText(fixture('ground-class-flyer.pdf'));
    expect(text).not.toMatch(/-- \d+ of \d+ --/);
  });

  it('comes out of the upload as the text the assistant will read', async () => {
    const text = await extractText(fixture('ground-class-flyer.pdf'), 'Ground class flyer.pdf', 'application/pdf');
    expect(text.startsWith('Test Ground Class')).toBe(true);
    expect(text.endsWith('Page two: to sign up, call the front desk.')).toBe(true);
  });

  it('is read as a PDF by its name when the browser sends no type', async () => {
    const text = await extractText(fixture('ground-class-flyer.pdf'), 'FLYER.PDF', '');
    expect(text).toContain('Three evenings in the classroom');
  });

  it('refuses a PDF that is one picture and says to type it instead', async () => {
    const attempt = extractText(fixture('picture-only-flyer.pdf'), 'flyer.pdf', 'application/pdf');
    await expect(attempt).rejects.toBeInstanceOf(UploadRefused);
    await expect(attempt).rejects.toThrow(PDF_NO_TEXT);
    expect(PDF_NO_TEXT).toContain('Type what it says in the box above');
  });

  it('a file that is not a PDF inside is a fault, not a worded refusal', async () => {
    const attempt = extractText(Buffer.from('this is not a pdf'), 'broken.pdf', 'application/pdf');
    await expect(attempt).rejects.toThrow();
    await expect(attempt).rejects.not.toBeInstanceOf(UploadRefused);
  });

  // The second fault, found by posting a PDF to a production build: bundled into the server's
  // chunks, pdf.js could not find its worker file ("Setting up fake worker failed"). A test
  // here runs unbundled and cannot see that, so this holds the two settings that fix it.
  it('the build keeps pdf.js out of the server bundle and ships its worker file', () => {
    const config = readFileSync(fileURLToPath(new URL('../../next.config.mjs', import.meta.url)), 'utf8');
    expect(config).toContain("serverComponentsExternalPackages: ['pdf-parse', 'pdfjs-dist']");
    expect(config).toContain("'/admin/bot-knowledge': ['./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs']");
    expect(readFileSync(fileURLToPath(new URL('../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url))).length).toBeGreaterThan(1000);
  });
});
