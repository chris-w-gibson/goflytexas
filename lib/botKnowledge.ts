import type Anthropic from '@anthropic-ai/sdk';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { botDocuments, type BotDocument } from '@/lib/db/schema';
import {
  formatKnowledgeText,
  MAX_EXTRACTED_BYTES,
  NO_KNOWLEDGE_FALLBACK,
  orderKnowledge,
  type Knowledge,
  type KnowledgeSource,
} from '@/lib/botKnowledgeRules';
import { clearKnowledgeCache, readKnowledgeCache, writeKnowledgeCache } from '@/lib/knowledgeCache';
import { PDF_NO_TEXT, readPdfText } from '@/lib/pdfText';

export { formatKnowledgeText, MAX_EXTRACTED_BYTES, NO_KNOWLEDGE_FALLBACK };
/** Max upload size accepted before extraction (PDFs compress text well). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const TEXT_MIME_TYPES = new Set(['text/plain', 'text/markdown']);
const TEXT_EXTENSIONS = ['.txt', '.md', '.markdown'];

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function isSupportedUpload(filename: string, mimeType: string): boolean {
  if (mimeType === 'application/pdf' || filename.toLowerCase().endsWith('.pdf')) {
    return true;
  }
  if (mimeType === DOCX_MIME || filename.toLowerCase().endsWith('.docx')) {
    return true;
  }
  if (TEXT_MIME_TYPES.has(mimeType)) return true;
  return TEXT_EXTENSIONS.some((ext) => filename.toLowerCase().endsWith(ext));
}

/**
 * A file we will not take, with the reason in words for the person who dropped it. Anything
 * else thrown while reading a file is a fault of ours: it is logged, and the page says the
 * file could not be read (Jim was shown "DOMMatrix is not defined", 2026-12-17).
 */
export class UploadRefused extends Error {}

/**
 * Extract plain text from an uploaded document buffer.
 * PDFs go through `readPdfText`; .txt/.md pass through as UTF-8.
 * Throws `UploadRefused`, worded for the person, on unsupported/oversized/empty input.
 */
export async function extractText(
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<string> {
  if (!isSupportedUpload(filename, mimeType)) {
    throw new UploadRefused('Unsupported file type. Upload a PDF, Word (.docx), .txt, or .md file.');
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new UploadRefused('File is too large (max 10 MB).');
  }

  let text: string;
  const isPdf = mimeType === 'application/pdf' || filename.toLowerCase().endsWith('.pdf');
  if (isPdf) {
    text = await readPdfText(buffer);
  } else if (
    mimeType === DOCX_MIME ||
    filename.toLowerCase().endsWith('.docx')
  ) {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    text = result.value;
  } else {
    text = buffer.toString('utf-8');
  }

  text = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  if (!text) {
    throw new UploadRefused(isPdf ? PDF_NO_TEXT : 'No text could be read from this file.');
  }
  if (Buffer.byteLength(text, 'utf-8') > MAX_EXTRACTED_BYTES) {
    throw new UploadRefused(
      `Extracted text is too long (over ${Math.round(MAX_EXTRACTED_BYTES / 1024)} KB). Split the document into smaller files and upload them separately.`,
    );
  }
  return text;
}

export async function createBotDocument(input: {
  title: string;
  filename: string;
  mimeType: string;
  content: string;
  uploadedBy: string | null;
  source?: KnowledgeSource;
  addedByName?: string | null;
}): Promise<BotDocument> {
  const [doc] = await db.insert(botDocuments).values(input).returning();
  return doc;
}

export async function listBotDocuments(): Promise<BotDocument[]> {
  return db.select().from(botDocuments).orderBy(desc(botDocuments.createdAt));
}

export async function getBotDocument(id: string): Promise<BotDocument | undefined> {
  const [doc] = await db
    .select()
    .from(botDocuments)
    .where(eq(botDocuments.id, id))
    .limit(1);
  return doc;
}

export async function setBotDocumentActive(id: string, isActive: boolean): Promise<void> {
  await db.update(botDocuments).set({ isActive }).where(eq(botDocuments.id, id));
}

export async function deleteBotDocument(id: string): Promise<void> {
  await db.delete(botDocuments).where(eq(botDocuments.id, id));
}

/** Someone opened it and changed the name or the text. */
export async function updateBotDocument(
  id: string,
  patch: { title: string; content: string },
  byName: string,
  now: Date = new Date(),
): Promise<void> {
  await db
    .update(botDocuments)
    .set({ title: patch.title, content: patch.content, updatedAt: now, updatedByName: byName })
    .where(eq(botDocuments.id, id));
}

/**
 * What the assistants read: the active documents in a deterministic order (`orderKnowledge`),
 * typed notes last. The order must be stable across requests: a shuffled list silently
 * invalidates the Anthropic prompt cache.
 */
export async function getActiveKnowledge(): Promise<Knowledge[]> {
  const rows = await db
    .select({
      id: botDocuments.id,
      title: botDocuments.title,
      content: botDocuments.content,
      source: botDocuments.source,
      createdAt: botDocuments.createdAt,
      updatedAt: botDocuments.updatedAt,
    })
    .from(botDocuments)
    .where(eq(botDocuments.isActive, true));
  return orderKnowledge(rows);
}

const KNOWLEDGE_CACHE_MS = 60 * 1000;

/** Call after any bot_documents change so the next turn sees it immediately. */
export function invalidateKnowledgeCache(): void {
  clearKnowledgeCache();
}

/**
 * The system block that carries the prompt-cache breakpoint. Identical content
 * for every request until a document changes — keep it byte-stable.
 * Kept for 60 s (`lib/knowledgeCache.ts`, one copy for the whole server): the voice
 * agent calls this on every spoken turn and the Postgres round trip was pure added latency.
 */
export async function buildKnowledgeBlock(): Promise<Anthropic.TextBlockParam> {
  const now = Date.now();
  const kept = readKnowledgeCache<Anthropic.TextBlockParam>(now, KNOWLEDGE_CACHE_MS);
  if (kept) return kept;
  const docs = await getActiveKnowledge();
  const block: Anthropic.TextBlockParam = {
    type: 'text',
    text: `Reference documents:\n\n${formatKnowledgeText(docs)}`,
    cache_control: { type: 'ephemeral' },
  };
  writeKnowledgeCache(now, block);
  return block;
}
