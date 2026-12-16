import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SAMPLE_PASSAGES,
  analyzeDhivehiPassage,
  resolveThaanaToken,
} from '../src/lib/dhivehiMorph.ts';
import { hydrateEntry, type CompactEntry } from '../src/lib/hydrate.ts';
import type { DictionaryEntry } from '../src/types/dictionary.ts';

const corePath = resolve(process.cwd(), 'public/data/dictionary-core.json');
const rawCore = JSON.parse(readFileSync(corePath, 'utf8')) as CompactEntry[];
const entries: DictionaryEntry[] = rawCore.map(hydrateEntry);
const headwordToId = new Map<string, number>();
for (const entry of entries) {
  headwordToId.set(entry.headword, entry.id);
}

describe('Dhivehi morphological analyzer (dhivehiMorph)', () => {
  const benchmarkProse =
    'ދިވެހިރާއްޖޭގެ ރަށްތަކާއި ފަޅުތަކުގައި މަސްވެރިކަމަކީ އިހު ޒަމާނުއްސުރެ ކުރަމުން އައި މުހިންމު މަސައްކަތެކެވެ. ދޯނިފަހަރުގައި ކަނޑަށް ނުކުމެ، މާކަނޑުން ކަނޑުމަސް ބާނައިގެން ރަށަށް ގެނެސް ކައްކައި ހިއްކުމަކީ ދިވެހީންގެ ދިރިއުޅުމާ ގުޅިފައިވާ ކަމެކެވެ.';

  it('resolves exact headwords directly with matchKind "exact"', () => {
    for (const hw of ['އިހު', 'މުހިންމު', 'ކަނޑުމަސް', 'ދޯނި', 'ލޯބި']) {
      const res = resolveThaanaToken(hw, headwordToId);
      expect(res.matchKind).toBe('exact');
      expect(res.matchedHeadword).toBe(hw);
      expect(res.entryId).toBe(headwordToId.get(hw));
      expect(res.strippedSuffix).toBeNull();
    }
  });

  it('peels plural, case, copula, and postpositional suffixes accurately', () => {
    const cases: Array<[string, string, string]> = [
      ['ރަށްތަކާއި', 'ރަށް', 'ތަކާއި'],
      ['ފަޅުތަކުގައި', 'ފަޅު', 'ތަކުގައި'],
      ['ދޯނިފަހަރުގައި', 'ދޯނި', 'ފަހަރުގައި'],
      ['ދިވެހީންގެ', 'ދިވެހީން', 'ގެ'],
    ];

    for (const [surface, expectedLemma, expectedSuffix] of cases) {
      const res = resolveThaanaToken(surface, headwordToId);
      expect(res.matchKind).toBe('stem');
      expect(res.matchedHeadword).toBe(expectedLemma);
      expect(res.strippedSuffix).toBe(expectedSuffix);
      expect(res.entryId).toBe(headwordToId.get(expectedLemma));
    }
  });

  it('restores Dhivehi morphophonemic alternations (-މ -> -ން, long vowel shortening, bare consonant stems, verbs)', () => {
    const cases: Array<[string, string]> = [
      // -މ -> -ން nasal restoration
      ['މަސްވެރިކަމަކީ', 'މަސްވެރިކަން'],
      ['ހިއްކުމަކީ', 'ހިއްކުން'],
      ['ދިރިއުޅުމާ', 'ދިރިއުޅުން'],
      ['ކަމެކެވެ', 'ކަން'],
      // final long vowel shortening ޭ -> ެ, ީ -> ި
      ['ދިވެހިރާއްޖޭގެ', 'ދިވެހިރާއްޖެ'],
      ['ތުނޑީގައި', 'ތުނޑި'],
      // bare consonant stem restoration (+ް, +ު)
      ['ކަނޑަށް', 'ކަނޑު'],
      ['މާކަނޑުން', 'މާކަނޑު'],
      ['ރަށަށް', 'ރަށް'],
      ['މަސައްކަތެކެވެ', 'މަސައްކަތް'],
      ['ޒަމާނުއްސުރެ', 'ޒަމާން'],
      // epenthetic -ު -> -ް
      ['ރަށުގައި', 'ރަށް'],
      // -ހ / -ހު -> -ސް lenition restoration
      ['ރުއްގަހުގެ', 'ރުއްގަސް'],
      ['ދުވަހުގެ', 'ދުވަސް'],
      ['ބަހަށް', 'ބަސް'],
      // -ން instrumental on -ި nouns
      ['ލޯބިން', 'ލޯބި'],
      // verbal participles & infinitives
      ['ކުރަމުން', 'ކުރުން'],
      ['ގުޅިފައިވާ', 'ގުޅުން'],
      ['ކައްކައި', 'ކެއްކުން'],
      ['ބާނައިގެން', 'ބޭނުން'],
      ['ނުކުމެ', 'ނުކުތުން'],
      ['ގެނެސް', 'ގެނައުން'],
      ['އައި', 'އައުން'],
    ];

    for (const [surface, expectedLemma] of cases) {
      const res = resolveThaanaToken(surface, headwordToId);
      expect(res.matchKind, `token: ${surface}`).toBe('stem');
      expect(res.matchedHeadword, `token: ${surface}`).toBe(expectedLemma);
      expect(res.entryId, `token: ${surface}`).toBe(headwordToId.get(expectedLemma));
    }
  });

  it('supports 2-pass chained suffix peeling', () => {
    const res = resolveThaanaToken('ރަށްތަކުގައެވެ', headwordToId);
    expect(res.matchKind).toBe('stem');
    expect(res.matchedHeadword).toBe('ރަށް');

    const res2 = resolveThaanaToken('މަސްވެރިކަމެއްގައެވެ', headwordToId);
    expect(res2.matchKind).toBe('stem');
    expect(res2.matchedHeadword).toBe('މަސްވެރިކަން');
  });

  it('falls back to safe longest-prefix headword match (>= 3 chars and >= 60% of token)', () => {
    const tinyMap = new Map<string, number>([
      ['ކަނޑު', 1],
      ['ރަ', 2], // too short (< 3 chars)
    ]);

    // 4 / 6 = 66.7% >= 60%, length 4 >= 3
    const matched = resolveThaanaToken('ކަނޑުދޮ', tinyMap);
    expect(matched.matchKind).toBe('prefix');
    expect(matched.matchedHeadword).toBe('ކަނޑު');
    expect(matched.entryId).toBe(1);
    expect(matched.strippedSuffix).toBe('ދޮ');

    // 4 / 8 = 50% < 60% -> must NOT match
    const tooLong = resolveThaanaToken('ކަނޑުދޮރު', tinyMap);
    expect(tooLong.matchKind).toBe('none');
    expect(tooLong.entryId).toBeNull();

    // prefix length 2 < 3 -> must NOT match
    const tooShort = resolveThaanaToken('ރަބ', tinyMap);
    expect(tooShort.matchKind).toBe('none');
  });

  it('preserves whitespace, newlines, punctuation, and non-Thaana tokens losslessly', () => {
    const input = '  "ދިވެހިރާއްޖޭގެ" ރަށްތަކާއި،\n\n2026 Maldives! (ކަނޑަށް).  ';
    const result = analyzeDhivehiPassage(input, headwordToId, entries);

    // Reconstructing raw tokens must exactly equal the original text
    const reconstructed = result.tokens.map((tok) => tok.raw).join('');
    expect(reconstructed).toBe(input);

    // Non-Thaana tokens are preserved but not counted as Thaana words
    expect(result.totalThaanaWords).toBe(3);
    expect(result.matchedWordCount).toBe(3);

    const quoteToken = result.tokens.find((tok) => tok.raw === '"ދިވެހިރާއްޖޭގެ"');
    expect(quoteToken?.clean).toBe('ދިވެހިރާއްޖޭގެ');
    expect(quoteToken?.matchedHeadword).toBe('ދިވެހިރާއްޖެ');

    const commaToken = result.tokens.find((tok) => tok.raw === 'ރަށްތަކާއި،');
    expect(commaToken?.clean).toBe('ރަށްތަކާއި');
    expect(commaToken?.matchedHeadword).toBe('ރަށް');

    const newlineToken = result.tokens.find((tok) => tok.raw === '\n\n');
    expect(newlineToken?.isWhitespace).toBe(true);
    expect(newlineToken?.isThaana).toBe(false);

    const englishToken = result.tokens.find((tok) => tok.raw === 'Maldives!');
    expect(englishToken?.isThaana).toBe(false);
    expect(englishToken?.matchKind).toBe('none');
  });

  it('achieves >= 85% lemma resolution accuracy on real inflected Maldivian prose', () => {
    const result = analyzeDhivehiPassage(benchmarkProse, headwordToId, entries);
    const accuracy = result.matchedWordCount / result.totalThaanaWords;

    expect(result.totalThaanaWords).toBeGreaterThanOrEqual(20);
    expect(accuracy).toBeGreaterThanOrEqual(0.85);
    expect(result.uniqueEntryIds.length).toBeGreaterThanOrEqual(18);

    // Every uniqueEntryId must exist in entriesById
    for (const id of result.uniqueEntryIds) {
      expect(result.entriesById[id]).toBeDefined();
      expect(result.entriesById[id].id).toBe(id);
    }
  });

  it('provides 3 authentic Maldivian sample passages that each achieve >= 85% coverage', () => {
    expect(SAMPLE_PASSAGES).toHaveLength(3);

    for (const passage of SAMPLE_PASSAGES) {
      expect(passage.id.length).toBeGreaterThan(0);
      expect(passage.titleEn.length).toBeGreaterThan(0);
      expect(passage.titleDv.length).toBeGreaterThan(0);
      expect(passage.text.length).toBeGreaterThan(20);

      const res = analyzeDhivehiPassage(passage.text, headwordToId, entries);
      const pct = res.matchedWordCount / res.totalThaanaWords;
      expect(pct, `Sample passage "${passage.id}" coverage`).toBeGreaterThanOrEqual(0.85);
    }
  });
});
