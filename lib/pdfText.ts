/**
 * The words in a PDF, for the assistant's knowledge.
 *
 * pdf.js (under pdf-parse 2) builds a `DOMMatrix` the moment it is loaded, for drawing
 * pages. A server has no `DOMMatrix`; pdf.js looks for one in `@napi-rs/canvas`, and the
 * production image does not carry that package (it is loaded by a computed `require`, so
 * the standalone build never copies it). The load then died with "DOMMatrix is not
 * defined" and every PDF was refused (Jim, 2026-12-17).
 *
 * Reading text never draws anything, so a stand-in that can only be constructed is enough.
 * It is set before pdf.js loads, which also stops pdf.js reaching for the canvas package's
 * one: a development machine and production then read a PDF the same way.
 *
 * That was half of it. Past that error a production build failed again: pdf.js starts its
 * worker by importing `pdf.worker.mjs` from beside itself, and bundled into the server's
 * chunks it could not find the file. `next.config.mjs` keeps `pdf-parse` and `pdfjs-dist`
 * out of the bundle and names the worker for the standalone output. Neither fault shows in
 * `next dev` or in a unit test: check a change here by posting a PDF to a production build
 * (`~/scripts/el-gate/gft1218/standalone_pdf_check.py`).
 */
export class PdfDomMatrixStandIn {}

function standInForDomMatrix(): void {
  const g = globalThis as { DOMMatrix?: unknown };
  if (!g.DOMMatrix) g.DOMMatrix = PdfDomMatrixStandIn;
}

/** Thrown for a PDF with no words in it (a scan, or a flyer saved as one picture). */
export const PDF_NO_TEXT =
  'This PDF has no text in it to read: it is a picture or a scan. Type what it says in the box above instead.';

export async function readPdfText(buffer: Buffer | Uint8Array): Promise<string> {
  standInForDomMatrix();
  const { PDFParse } = await import('pdf-parse');
  // A copy: pdf.js takes the bytes it is given for itself, and the caller may still hold them.
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    // No "-- 1 of 2 --" line after each page: it is not in the document, the assistant would
    // read it as if it were, and a PDF with no words came out as that line alone.
    const result = await parser.getText({ pageJoiner: '' });
    return result.text;
  } finally {
    await parser.destroy();
  }
}
