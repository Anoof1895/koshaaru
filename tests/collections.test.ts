import { describe, expect, it } from 'vitest';
import {
  CUSTOM_COLLECTIONS_META_KEY,
  MAX_COLLECTION_NAME_LEN,
  MAX_COLLECTION_WORDS,
  addWordToCollection,
  buildPrintableFlashcardHtml,
  buildSharedDeckUrl,
  createCollection,
  decodeSharedDeckParam,
  deleteCollection,
  encodeSharedDeckParam,
  exportCollectionToAnkiTsv,
  removeWordFromCollection,
  renameCollection,
  toggleWordInCollection,
  type CustomCollection,
} from '../src/lib/collections.ts';
import {
  INLINE_DECK_SEARCH_THRESHOLD,
  filterDeckEntryIds,
} from '../src/components/CollectionsManager.tsx';
import type { DictionaryEntry } from '../src/types/dictionary.ts';

function makeEntry(overrides: Partial<DictionaryEntry> & { id: number; headword: string }): DictionaryEntry {
  return {
    romanized: '',
    graphemeCount: 3,
    wordclasses: ['ނ'],
    inferredWordclass: null,
    senses: ['މާނަ'],
    categories: [],
    dialects: [],
    registers: [],
    synonymIds: [],
    synonymOfIds: [],
    explicitBaseIds: [],
    familyIds: [],
    familyRoot: null,
    referencedInCount: 0,
    isCuratedDaily: true,
    ...overrides,
  };
}

describe('collections constants & CRUD operations', () => {
  it('exports expected constants', () => {
    expect(CUSTOM_COLLECTIONS_META_KEY).toBe('custom_collections');
    expect(MAX_COLLECTION_NAME_LEN).toBe(48);
    expect(MAX_COLLECTION_WORDS).toBe(200);
  });

  it('creates, renames, and deletes collections immutably', () => {
    const initial: CustomCollection[] = [];
    const { collections: afterCreate, created } = createCollection(
      initial,
      '  ކަނޑުގެ   ބަސްތައް  ',
      [10, 20, 10, -5, 1.5, 30],
      '  Ocean & sailing words  '
    );

    expect(initial).toHaveLength(0);
    expect(afterCreate).toHaveLength(1);
    expect(created.name).toBe('ކަނޑުގެ ބަސްތައް');
    expect(created.description).toBe('Ocean & sailing words');
    expect(created.entryIds).toEqual([10, 20, 30]);
    expect(created.id).toBeTruthy();

    const afterRename = renameCollection(
      afterCreate,
      created.id,
      'Maritime Deck',
      'Updated description'
    );
    expect(afterCreate[0].name).toBe('ކަނޑުގެ ބަސްތައް');
    expect(afterRename[0].name).toBe('Maritime Deck');
    expect(afterRename[0].description).toBe('Updated description');

    const clearedDesc = renameCollection(afterRename, created.id, 'Maritime Deck', '   ');
    expect(clearedDesc[0].description).toBeUndefined();

    const afterDelete = deleteCollection(clearedDesc, created.id);
    expect(afterDelete).toHaveLength(0);
    expect(clearedDesc).toHaveLength(1);
  });

  it('truncates overly long names and falls back when name is blank', () => {
    const longName = 'A'.repeat(MAX_COLLECTION_NAME_LEN + 25);
    const { created: longDeck } = createCollection([], longName);
    expect(longDeck.name.length).toBe(MAX_COLLECTION_NAME_LEN);

    const { created: blankDeck } = createCollection([], '    ');
    expect(blankDeck.name).toBe('Untitled Deck');
  });

  it('adds, removes, and toggles words while deduplicating and enforcing MAX_COLLECTION_WORDS', () => {
    const { collections: start, created } = createCollection([], 'Core Deck', [1, 2]);

    const added = addWordToCollection(start, created.id, 3);
    expect(added[0].entryIds).toEqual([1, 2, 3]);

    // Adding a duplicate or invalid ID is a no-op
    expect(addWordToCollection(added, created.id, 2)).toBe(added);
    expect(addWordToCollection(added, created.id, -1)).toBe(added);
    expect(addWordToCollection(added, created.id, 3.14)).toBe(added);

    // Toggle off & back on
    const toggledOff = toggleWordInCollection(added, created.id, 2);
    expect(toggledOff[0].entryIds).toEqual([1, 3]);

    const toggledOn = toggleWordInCollection(toggledOff, created.id, 4);
    expect(toggledOn[0].entryIds).toEqual([1, 3, 4]);

    // Remove word
    const removed = removeWordFromCollection(toggledOn, created.id, 1);
    expect(removed[0].entryIds).toEqual([3, 4]);

    // Enforce MAX_COLLECTION_WORDS on create and add
    const overflowIds = Array.from({ length: MAX_COLLECTION_WORDS + 40 }, (_, i) => i + 1);
    const { collections: fullList, created: fullDeck } = createCollection(
      [],
      'Full Deck',
      overflowIds
    );
    expect(fullDeck.entryIds).toHaveLength(MAX_COLLECTION_WORDS);
    expect(addWordToCollection(fullList, fullDeck.id, 999999)).toBe(fullList);
  });
});

describe('shareable ?deck= URL encoding & decoding', () => {
  it('round-trips Unicode Thaana and English deck names cleanly with URL-safe base64url', () => {
    const payload = {
      name: 'މަސްމަހާމެހި — Reef Fish',
      entryIds: [0, 42, 1337, 42, 9001],
    };

    const param = encodeSharedDeckParam(payload);
    expect(param).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(param).not.toContain('+');
    expect(param).not.toContain('/');
    expect(param).not.toContain('=');

    const decoded = decodeSharedDeckParam(param);
    expect(decoded).toEqual({
      name: 'މަސްމަހާމެހި — Reef Fish',
      entryIds: [0, 42, 1337, 9001],
    });
  });

  it('caps encoded/decoded entryIds at MAX_COLLECTION_WORDS and builds valid ?deck= URLs', () => {
    const manyIds = Array.from({ length: MAX_COLLECTION_WORDS + 50 }, (_, i) => i);
    const url = buildSharedDeckUrl('https://koshaaru.app/', '/index.html', {
      name: 'ދިވެހި ލިސްޓު',
      entryIds: manyIds,
    });

    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://koshaaru.app');
    expect(parsed.pathname).toBe('/index.html');
    const deckParam = parsed.searchParams.get('deck');
    expect(deckParam).toBeTruthy();

    const decoded = decodeSharedDeckParam(deckParam!);
    expect(decoded).not.toBeNull();
    expect(decoded!.name).toBe('ދިވެހި ލިސްޓު');
    expect(decoded!.entryIds).toHaveLength(MAX_COLLECTION_WORDS);
  });

  it('rejects malformed, empty, or invalid payloads cleanly with null', () => {
    expect(decodeSharedDeckParam('')).toBeNull();
    expect(decodeSharedDeckParam('   ')).toBeNull();
    expect(decodeSharedDeckParam('not!valid+base64/')).toBeNull();
    expect(decodeSharedDeckParam('a')).toBeNull(); // invalid length mod 4 === 1
    expect(decodeSharedDeckParam('e30')).toBeNull(); // "{}"

    const encodeRaw = (obj: unknown) => {
      const bytes = new TextEncoder().encode(JSON.stringify(obj));
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    };

    expect(decodeSharedDeckParam(encodeRaw({ v: 1, n: 'Empty', w: [] }))).toBeNull();
    expect(decodeSharedDeckParam(encodeRaw({ v: 1, n: '   ', w: [1, 2] }))).toBeNull();
    expect(decodeSharedDeckParam(encodeRaw({ v: 1, n: 'Neg', w: [1, -3] }))).toBeNull();
    expect(decodeSharedDeckParam(encodeRaw({ v: 1, n: 'Float', w: [1.5] }))).toBeNull();
    expect(decodeSharedDeckParam(encodeRaw({ v: 1, n: 'Str', w: ['12'] }))).toBeNull();
    expect(decodeSharedDeckParam(encodeRaw([1, 2, 3]))).toBeNull();
  });
});

describe('Anki .tsv export', () => {
  it('formats Front, Back, and Tags cleanly and escapes embedded tabs/newlines', () => {
    const entries: DictionaryEntry[] = [
      makeEntry({
        id: 1,
        headword: 'ދޯނި',
        romanized: 'dhoni',
        enGloss: 'traditional\tMaldivian boat',
        enMeaning: 'Wooden\nsailing vessel',
        senses: ['ދަތުރުކުރާ\tއޮޑި', 'މަސްވެރިކަމަށް\nބޭނުންކުރާ އުޅަނދު'],
      }),
      makeEntry({
        id: 2,
        headword: 'ކަނޑު',
        romanized: 'kandu',
        enGloss: 'sea',
        enMeaning: 'sea',
        senses: ['މާސިންގާ ލޮނުފެންގަނޑު'],
      }),
    ];

    const tsv = exportCollectionToAnkiTsv('Sea & Boats 101!', entries);
    const lines = tsv.split('\n');
    expect(lines).toHaveLength(2);

    const cols1 = lines[0].split('\t');
    expect(cols1).toHaveLength(3);
    expect(cols1[0]).toBe('ދޯނި (/dhoni/)');
    expect(cols1[1]).toContain('traditional Maldivian boat');
    expect(cols1[1]).toContain('Wooden / sailing vessel');
    expect(cols1[1]).toContain('1. ދަތުރުކުރާ އޮޑި ; 2. މަސްވެރިކަމަށް / ބޭނުންކުރާ އުޅަނދު');
    expect(cols1[2]).toBe('koshaaru sea-boats-101');

    const cols2 = lines[1].split('\t');
    expect(cols2).toHaveLength(3);
    expect(cols2[0]).toBe('ކަނޑު (/kandu/)');
    expect(cols2[1]).toBe('sea | މާސިންގާ ލޮނުފެންގަނޑު');
    expect(cols2[2]).toBe('koshaaru sea-boats-101');
  });

  it('handles Thaana deck names, symbol-only names, and empty entry arrays', () => {
    const entry = makeEntry({ id: 5, headword: 'ފަރު', romanized: 'faru', senses: ['މުރަކަ ފަރު'] });
    const thaanaTsv = exportCollectionToAnkiTsv('ކަނޑުގެ ބަސްތައް', [entry]);
    expect(thaanaTsv.split('\t')[2]).toBe('koshaaru ކަނޑުގެ-ބަސްތައް');

    const symbolTsv = exportCollectionToAnkiTsv('!!!', [entry]);
    expect(symbolTsv.split('\t')[2]).toBe('koshaaru custom-deck');

    expect(exportCollectionToAnkiTsv('Empty', [])).toBe('');
  });
});

describe('printable flashcard HTML export', () => {
  it('generates 2-column @media print flashcard HTML and escapes all HTML entities', () => {
    const entries: DictionaryEntry[] = [
      makeEntry({
        id: 7,
        headword: 'މަސް<script>alert(1)</script>',
        romanized: 'mas & "fish"',
        enGloss: "fish's <reef>",
        senses: ['ކަނޑުގައި އުޅޭ <b>ދިރުން</b>'],
      }),
    ];

    const html = buildPrintableFlashcardHtml('<img src=x onerror=alert(1)> & Deck', entries, 'en');

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('grid-template-columns: repeat(2, 1fr)');
    expect(html).toContain('@media print');
    expect(html).toContain('break-inside: avoid');
    expect(html).toContain('font-family: "Faruma"');
    expect(html).toContain('dir="rtl"');

    // Escaped entities present; raw unescaped tags absent
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; Deck');
    expect(html).toContain('މަސް&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('/mas &amp; &quot;fish&quot;/');
    expect(html).toContain('fish&#39;s &lt;reef&gt;');
    expect(html).toContain('ކަނޑުގައި އުޅޭ &lt;b&gt;ދިރުން&lt;/b&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x');
  });

  it('supports Dhivehi UI mode without any blank U+07B1 character', () => {
    const entry = makeEntry({
      id: 9,
      headword: 'އޮޑި',
      romanized: 'odi',
      enGloss: 'vessel',
      senses: ['ދަތުރުކުރާ އުޅަނދު'],
    });
    const htmlDv = buildPrintableFlashcardHtml('އޮޑިދޯނި ލިސްޓު', [entry], 'dv');
    expect(htmlDv).toContain('<html lang="dv">');
    expect(htmlDv).toContain('dir="rtl"');
    expect(htmlDv).not.toContain('\u07b1');
  });
});

describe('inline deck word search filtering', () => {
  const entriesById: Record<number, DictionaryEntry> = {
    1: makeEntry({ id: 1, headword: 'ދޯނި', romanized: 'dhoni', enGloss: 'Maldivian boat' }),
    2: makeEntry({ id: 2, headword: 'ކަނޑު', romanized: 'kandu', enGloss: 'sea, ocean' }),
    3: makeEntry({ id: 3, headword: 'ފަރު', romanized: 'faru', enGloss: 'coral reef' }),
    4: makeEntry({ id: 4, headword: 'މަސް', romanized: 'mas', enGloss: 'fish', enMeaning: 'skipjack tuna' }),
    5: makeEntry({ id: 5, headword: 'ވައި', romanized: 'vai', enGloss: 'wind' }),
    6: makeEntry({ id: 6, headword: 'ރާޅު', romanized: 'raalhu', enGloss: 'wave, surf' }),
  };
  const allIds = [1, 2, 3, 4, 5, 6, 999];

  it('uses threshold of 6 and returns all IDs when query is blank', () => {
    expect(INLINE_DECK_SEARCH_THRESHOLD).toBe(6);
    expect(filterDeckEntryIds(allIds, entriesById, '')).toEqual(allIds);
    expect(filterDeckEntryIds(allIds, entriesById, '   ')).toEqual(allIds);
  });

  it('filters by Thaana headword, romanization, English gloss, and English meaning', () => {
    expect(filterDeckEntryIds(allIds, entriesById, 'ކަނޑު')).toEqual([2]);
    expect(filterDeckEntryIds(allIds, entriesById, 'RAALHU')).toEqual([6]);
    expect(filterDeckEntryIds(allIds, entriesById, 'reef')).toEqual([3]);
    expect(filterDeckEntryIds(allIds, entriesById, 'tuna')).toEqual([4]);
    expect(filterDeckEntryIds(allIds, entriesById, 'nomatchxyz')).toEqual([]);
  });
});
