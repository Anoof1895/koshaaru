import type { DictionaryEntry, UiLanguage } from '../types/dictionary.ts';

export const CUSTOM_COLLECTIONS_META_KEY = 'custom_collections';
export const MAX_COLLECTION_NAME_LEN = 48;
export const MAX_COLLECTION_WORDS = 200;

const MAX_DESCRIPTION_LEN = 160;
const MAX_SHARED_PARAM_LEN = 16384;

export interface CustomCollection {
  id: string;
  name: string;
  description?: string;
  entryIds: number[];
  createdAt: string;
  updatedAt: string;
}

export interface SharedDeckPayload {
  name: string;
  entryIds: number[];
}

interface EncodedSharedDeckV1 {
  v: 1;
  n: string;
  w: number[];
}

function sanitizeName(raw: string, fallback = 'Untitled Deck'): string {
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (!collapsed) return fallback;
  return Array.from(collapsed).slice(0, MAX_COLLECTION_NAME_LEN).join('').trim() || fallback;
}

function sanitizeDescription(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (!collapsed) return undefined;
  return Array.from(collapsed).slice(0, MAX_DESCRIPTION_LEN).join('').trim() || undefined;
}

function isValidEntryId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function normalizeEntryIds(ids?: readonly number[]): number[] {
  if (!ids || ids.length === 0) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const id of ids) {
    if (!isValidEntryId(id)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_COLLECTION_WORDS) break;
  }
  return out;
}

function generateCollectionId(existing: readonly CustomCollection[]): string {
  const existingIds = new Set(existing.map((c) => c.id));
  for (let attempt = 0; attempt < 12; attempt++) {
    let candidate: string;
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      candidate = `deck_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    } else {
      const ts = Date.now().toString(36);
      const rand = Math.random().toString(36).slice(2, 8);
      candidate = `deck_${ts}_${rand}`;
    }
    if (!existingIds.has(candidate)) {
      return candidate;
    }
  }
  return `deck_${Date.now().toString(36)}_${existing.length + 1}`;
}

export function createCollection(
  collections: CustomCollection[],
  name: string,
  initialEntryIds: number[] = [],
  description?: string
): { collections: CustomCollection[]; created: CustomCollection } {
  const now = new Date().toISOString();
  const cleanDescription = sanitizeDescription(description);
  const created: CustomCollection = {
    id: generateCollectionId(collections),
    name: sanitizeName(name),
    ...(cleanDescription ? { description: cleanDescription } : {}),
    entryIds: normalizeEntryIds(initialEntryIds),
    createdAt: now,
    updatedAt: now,
  };
  return {
    collections: [created, ...collections],
    created,
  };
}

export function renameCollection(
  collections: CustomCollection[],
  id: string,
  name: string,
  description?: string
): CustomCollection[] {
  const idx = collections.findIndex((c) => c.id === id);
  if (idx < 0) return collections;
  const now = new Date().toISOString();
  return collections.map((col) => {
    if (col.id !== id) return col;
    const nextDescription =
      description !== undefined ? sanitizeDescription(description) : col.description;
    const updated: CustomCollection = {
      id: col.id,
      name: sanitizeName(name, col.name),
      ...(nextDescription ? { description: nextDescription } : {}),
      entryIds: col.entryIds,
      createdAt: col.createdAt,
      updatedAt: now,
    };
    return updated;
  });
}

export function deleteCollection(
  collections: CustomCollection[],
  id: string
): CustomCollection[] {
  if (!collections.some((c) => c.id === id)) return collections;
  return collections.filter((c) => c.id !== id);
}

export function addWordToCollection(
  collections: CustomCollection[],
  collectionId: string,
  entryId: number
): CustomCollection[] {
  if (!isValidEntryId(entryId)) return collections;
  const target = collections.find((c) => c.id === collectionId);
  if (!target) return collections;
  if (target.entryIds.includes(entryId)) return collections;
  if (target.entryIds.length >= MAX_COLLECTION_WORDS) return collections;

  const now = new Date().toISOString();
  return collections.map((col) =>
    col.id === collectionId
      ? {
          ...col,
          entryIds: [...col.entryIds, entryId],
          updatedAt: now,
        }
      : col
  );
}

export function removeWordFromCollection(
  collections: CustomCollection[],
  collectionId: string,
  entryId: number
): CustomCollection[] {
  const target = collections.find((c) => c.id === collectionId);
  if (!target || !target.entryIds.includes(entryId)) return collections;

  const now = new Date().toISOString();
  return collections.map((col) =>
    col.id === collectionId
      ? {
          ...col,
          entryIds: col.entryIds.filter((id) => id !== entryId),
          updatedAt: now,
        }
      : col
  );
}

export function toggleWordInCollection(
  collections: CustomCollection[],
  collectionId: string,
  entryId: number
): CustomCollection[] {
  const target = collections.find((c) => c.id === collectionId);
  if (!target) return collections;
  if (target.entryIds.includes(entryId)) {
    return removeWordFromCollection(collections, collectionId, entryId);
  }
  return addWordToCollection(collections, collectionId, entryId);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let chunk = '';
    for (let j = 0; j < slice.length; j++) {
      chunk += String.fromCharCode(slice[j]);
    }
    binary += chunk;
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(param: string): Uint8Array | null {
  const trimmed = param.trim();
  if (!trimmed || trimmed.length > MAX_SHARED_PARAM_LEN) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) return null;
  if (trimmed.length % 4 === 1) return null;

  const base64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (base64.length % 4)) % 4;
  const padded = base64 + '='.repeat(padLen);

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function encodeSharedDeckParam(payload: SharedDeckPayload): string {
  const cleanName = sanitizeName(payload.name);
  const cleanIds = normalizeEntryIds(payload.entryIds);
  const compact: EncodedSharedDeckV1 = {
    v: 1,
    n: cleanName,
    w: cleanIds,
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

export function decodeSharedDeckParam(param: string): SharedDeckPayload | null {
  if (typeof param !== 'string') return null;
  const bytes = base64UrlToBytes(param);
  if (!bytes || bytes.length === 0) return null;

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const rawName = typeof record.n === 'string' ? record.n : typeof record.name === 'string' ? record.name : null;
  const rawIds = Array.isArray(record.w) ? record.w : Array.isArray(record.entryIds) ? record.entryIds : null;

  if (rawName === null || rawIds === null) return null;
  const trimmedName = rawName.trim().replace(/\s+/g, ' ');
  if (!trimmedName) return null;
  if (rawIds.length === 0) return null;

  const seen = new Set<number>();
  const entryIds: number[] = [];
  for (const item of rawIds) {
    if (!isValidEntryId(item)) {
      return null;
    }
    if (seen.has(item)) continue;
    seen.add(item);
    entryIds.push(item);
    if (entryIds.length >= MAX_COLLECTION_WORDS) break;
  }

  if (entryIds.length === 0) return null;

  return {
    name: Array.from(trimmedName).slice(0, MAX_COLLECTION_NAME_LEN).join('').trim(),
    entryIds,
  };
}

export function buildSharedDeckUrl(
  origin: string,
  pathname: string,
  payload: SharedDeckPayload
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanPath = pathname ? (pathname.startsWith('/') ? pathname : `/${pathname}`) : '/';
  const encoded = encodeSharedDeckParam(payload);
  return `${cleanOrigin}${cleanPath}?deck=${encodeURIComponent(encoded)}`;
}

function sanitizeTsvCell(value: string): string {
  return value
    .replace(/\t+/g, ' ')
    .replace(/\r?\n+/g, ' / ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function slugifyDeckTag(name: string): string {
  const lowered = name.trim().toLowerCase();
  // Preserve ASCII alphanumerics and Thaana characters (U+0780-U+07B0); convert separators to '-'
  const cleaned = lowered
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9\u0780-\u07b0-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'custom-deck';
}

export function exportCollectionToAnkiTsv(
  collectionName: string,
  entries: DictionaryEntry[]
): string {
  if (entries.length === 0) return '';
  const deckSlug = slugifyDeckTag(collectionName);
  const tags = `koshaaru ${deckSlug}`;

  const lines = entries.map((entry) => {
    const headword = sanitizeTsvCell(entry.headword);
    const romanized = sanitizeTsvCell(entry.romanized || '');
    const front = romanized ? `${headword} (/${romanized}/)` : headword;

    const backParts: string[] = [];
    const gloss = sanitizeTsvCell(entry.enGloss || '');
    const meaning = sanitizeTsvCell(entry.enMeaning || '');
    if (gloss && meaning && meaning.toLowerCase() !== gloss.toLowerCase()) {
      backParts.push(`${gloss} — ${meaning}`);
    } else if (gloss) {
      backParts.push(gloss);
    } else if (meaning) {
      backParts.push(meaning);
    }

    const cleanSenses = entry.senses
      .map((s) => sanitizeTsvCell(s))
      .filter((s) => s.length > 0);
    if (cleanSenses.length === 1) {
      backParts.push(cleanSenses[0]);
    } else if (cleanSenses.length > 1) {
      backParts.push(cleanSenses.map((s, idx) => `${idx + 1}. ${s}`).join(' ; '));
    }

    const back = sanitizeTsvCell(backParts.join(' | '));
    return `${front}\t${back}\t${tags}`;
  });

  return lines.join('\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPrintableFlashcardHtml(
  collectionName: string,
  entries: DictionaryEntry[],
  lang: UiLanguage
): string {
  const safeDeckName = escapeHtml(sanitizeName(collectionName));
  const isEn = lang === 'en';
  const htmlLang = isEn ? 'en' : 'dv';
  const headerDir = isEn ? 'ltr' : 'rtl';
  const wordCountLabel = isEn
    ? `${entries.length} ${entries.length === 1 ? 'word' : 'words'}`
    : `${entries.length} ބަސް`;
  const brandTitle = isEn ? 'Koshaaru Flashcards' : 'ކޮށާރު — ފްލޭޝްކާޑު';
  const printBtnLabel = isEn ? 'Print Flashcards' : 'ޕްރިންޓްކުރޭ';
  const cutHint = isEn
    ? 'Cut along dashed borders for double-check study cards'
    : 'ކާޑުތައް ވަކިކުރުމަށް ރޮނގުދެމިފައިވާ ކައިރިން ކަފާލައްވާ';

  const cardsHtml = entries
    .map((entry, idx) => {
      const safeHeadword = escapeHtml(entry.headword);
      const safeRomanized = entry.romanized ? escapeHtml(entry.romanized) : '';
      const safeGloss = entry.enGloss ? escapeHtml(entry.enGloss) : '';
      const primarySense = entry.senses[0] ? escapeHtml(entry.senses[0]) : '';

      return `      <article class="card">
        <div class="card-top">
          <span class="card-index" dir="ltr">#${idx + 1}</span>
          <div class="headword" dir="rtl">${safeHeadword}</div>
          ${safeRomanized ? `<div class="romanized" dir="ltr">/${safeRomanized}/</div>` : ''}
        </div>
        <div class="card-divider"></div>
        <div class="card-back">
          ${safeGloss ? `<div class="en-gloss" dir="ltr">${safeGloss}</div>` : ''}
          ${primarySense ? `<p class="sense" dir="rtl">${primarySense}</p>` : ''}
        </div>
      </article>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeDeckName} — ${escapeHtml(brandTitle)}</title>
  <style>
    @font-face {
      font-family: "Faruma";
      src: url("/fonts/Faruma.woff2") format("woff2"), url("/fonts/Faruma.ttf") format("truetype");
      font-weight: 100 900;
      font-style: normal;
      font-display: swap;
    }
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      padding: 20px;
      background: #FAF7F2;
      color: #142126;
      font-family: "Faruma", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      max-width: 900px;
      margin: 0 auto;
    }
    .deck-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 12px;
      margin-bottom: 16px;
      border-bottom: 2px solid #0D6E6E;
    }
    .deck-title {
      margin: 0;
      font-size: 22px;
      line-height: 1.8;
      color: #142126;
    }
    .deck-meta {
      margin: 2px 0 0;
      font-size: 12px;
      color: #52636A;
      line-height: 1.7;
    }
    .print-btn {
      cursor: pointer;
      border: none;
      border-radius: 10px;
      background: #0D6E6E;
      color: #FFFFFF;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      padding: 8px 14px;
      white-space: nowrap;
    }
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 12px;
    }
    .card {
      background: #FFFFFF;
      border: 1.5px dashed #C7BDAE;
      border-radius: 14px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 168px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .card-top {
      position: relative;
      text-align: center;
      padding-bottom: 8px;
    }
    .card-index {
      position: absolute;
      top: 0;
      left: 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      color: #52636A;
    }
    .headword {
      font-family: "Faruma", system-ui, sans-serif;
      font-size: 26px;
      font-weight: 700;
      line-height: 1.95;
      color: #142126;
    }
    .romanized {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: #52636A;
      margin-top: 2px;
    }
    .card-divider {
      height: 1px;
      background: #E4DCCE;
      margin: 6px 0 10px;
    }
    .card-back {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .en-gloss {
      font-size: 12px;
      font-weight: 700;
      color: #0D6E6E;
      line-height: 1.4;
      text-align: left;
    }
    .sense {
      margin: 0;
      font-family: "Faruma", system-ui, sans-serif;
      font-size: 13px;
      line-height: 2;
      color: #142126;
      text-align: right;
    }
    @page {
      margin: 12mm;
    }
    @media print {
      body {
        background: #FFFFFF;
        padding: 0;
      }
      .no-print {
        display: none !important;
      }
      .cards-grid {
        grid-template-columns: repeat(2, 1fr);
        gap: 10px;
      }
      .card {
        break-inside: avoid;
        page-break-inside: avoid;
      }
    }
  </style>
</head>
<body>
  <main class="sheet">
    <header class="deck-header" dir="${headerDir}">
      <div>
        <h1 class="deck-title">${safeDeckName}</h1>
        <p class="deck-meta">${escapeHtml(brandTitle)} · ${escapeHtml(wordCountLabel)} · ${escapeHtml(cutHint)}</p>
      </div>
      <button type="button" class="print-btn no-print" onclick="window.print()">${escapeHtml(printBtnLabel)}</button>
    </header>
    <section class="cards-grid">
${cardsHtml}
    </section>
  </main>
</body>
</html>`;
}
