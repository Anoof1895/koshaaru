import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '../src/types/dictionary.ts';
import { THAANA_PRIMARY_CONSONANTS } from '../src/lib/thaana.ts';
import {
  DEFAULT_SPELLING_BEE_STATS,
  SPELLING_BEE_META_KEYS,
  buildSpellingBeeShareText,
  extractBaseConsonants,
  generateSpellingBeeHive,
  getSpellingBeeRank,
  matchSpellingBeeGuess,
  scoreSpellingBeeWord,
} from '../src/lib/spellingBee.ts';

function makeEntry(
  id: number,
  headword: string,
  overrides: Partial<DictionaryEntry> = {}
): DictionaryEntry {
  return {
    id,
    headword,
    romanized: overrides.romanized ?? `word-${id}`,
    graphemeCount: headword.length,
    wordclasses: ['ނ'],
    inferredWordclass: null,
    senses: overrides.senses ?? ['މާނަ'],
    enGloss: overrides.enGloss,
    categories: [],
    dialects: [],
    registers: [],
    synonymIds: [],
    synonymOfIds: [],
    explicitBaseIds: [],
    familyIds: [],
    familyRoot: null,
    referencedInCount: overrides.referencedInCount ?? 0,
    isCuratedDaily: overrides.isCuratedDaily ?? true,
  };
}

/**
 * Builds a deterministic synthetic corpus with 2 distinct 7-consonant pangram families
 * (each having ~25 valid words) plus invalid candidates (spaces, 2-letter, ޱ, dotted letters).
 */
function buildSyntheticCorpus(): DictionaryEntry[] {
  const entries: DictionaryEntry[] = [];
  let nextId = 1;

  // Family A: 7 primary consonants: ކ, ރ, ނ, މ, ލ, ސ, ދ
  const famA = ['ކ', 'ރ', 'ނ', 'މ', 'ލ', 'ސ', 'ދ'];
  // Pangram using all 7 consonants with various fili
  entries.push(
    makeEntry(nextId++, 'ކަރަނަމަލަސަދު', {
      romanized: 'karanamalasadh',
      enGloss: 'family A pangram',
      referencedInCount: 10,
    })
  );
  // 42 additional 3-to-5 consonant words from Family A so multiple center letters yield 20..80 words
  const aCombos = [
    'ކަރަން', 'ކަމަލު', 'ކަސަދު', 'ކަނަދު', 'ކަރަމަ', 'ކަލަސަ', 'ކަސަމަ',
    'ރަނަމަ', 'ރަލަސަ', 'ރަދަކަ', 'ރަމަލަ', 'ރަސަދަ', 'ނަމަލަ', 'ނަސަދަ',
    'ނަކަރަ', 'ނަލަދަ', 'މަލަސަ', 'މަދަކަ', 'މަރަނަ', 'މަސަލަ', 'ލަސަދަ',
    'ލަކަރަ', 'ލަނަމަ', 'ސަދަކަ', 'ސަރަނަ', 'ސަމަލަ', 'ދަކަރަ', 'ދަނަމަ',
    'ކަރަނަމަ', 'މަލަސަދަ', 'ރަނަމަލަ', 'ކަސަދަރަ', 'ނަމަސަކަ', 'ލަދަރަމަ',
    'ކަރަލަސަ', 'ކަނަމަދަ', 'ކަލަދަރަ', 'ރަސަކަނަ', 'މަކަރަދަ', 'ލަސަކަނަ',
    'ސަކަރަލަ', 'ދަކަރަމަ', 'ނަރަކަސަ', 'މަރަކަލަ',
  ];
  for (const w of aCombos) {
    entries.push(
      makeEntry(nextId++, w, {
        enGloss: `gloss-${nextId}`,
        referencedInCount: 3,
      })
    );
  }

  // Family B: 7 primary consonants: ހ, ބ, ވ, ފ, ތ, ގ, ޖ
  entries.push(
    makeEntry(nextId++, 'ހަބަވަފަތަގަޖު', {
      romanized: 'habavafathagaju',
      enGloss: 'family B pangram',
      referencedInCount: 12,
    })
  );
  const bCombos = [
    'ހަބަވަ', 'ހަފަތަ', 'ހަގަޖަ', 'ހަބަތަ', 'ހަވަފަ', 'ހަފަގަ', 'ހަބަޖަ',
    'ބަވަފަ', 'ބަތަގަ', 'ބަޖަހަ', 'ބަފަޖަ', 'ވަފަތަ', 'ވަގަޖަ', 'ވަހަބަ',
    'ފަތަގަ', 'ފަޖަހަ', 'ފަބަވަ', 'ތަގަޖަ', 'ތަހަބަ', 'ތަވަފަ', 'ގަޖަހަ',
    'ގަބަވަ', 'ގަފަތަ', 'ޖަހަބަ', 'ޖަވަފަ', 'ޖަތަގަ', 'ހަބަވަފަ', 'ފަތަގަޖަ',
    'ބަވަފަތަ', 'ހަފަގަޖަ', 'ވަތަގަބަ', 'ހަބަތަޖަ', 'ފަގަޖަހަ', 'ތަބަވަޖަ',
    'ހަބަވަތަ', 'ހަފަޖަބަ', 'ހަގަވަފަ', 'ބަހަފަގަ', 'ވަބަހަޖަ', 'ފަހަބަތަ',
    'ތަހަފަޖަ', 'ގަހަބަވަ', 'ޖަހަފަގަ', 'ބަވަތަހަ',
  ];
  for (const w of bCombos) {
    entries.push(
      makeEntry(nextId++, w, {
        enGloss: `gloss-${nextId}`,
        referencedInCount: 2,
      })
    );
  }

  // Duplicate baseSignature entries to verify canonical deduplication
  // 'ކަރަން' has baseSignature 'ކރނ' (already added above with curated=true, enGloss set, ref=3)
  // Add an even higher priority duplicate with ref=50
  entries.push(
    makeEntry(nextId++, 'ކުރަނީ', {
      romanized: 'kuranee',
      enGloss: 'preferred duplicate',
      referencedInCount: 50,
      isCuratedDaily: true,
    })
  );

  // Invalid entries that MUST be excluded:
  // 1. Contains ޱ (U+07B1)
  entries.push(makeEntry(nextId++, 'ކަޱަބަވަފަތަގަ'));
  // 2. Multi-word phrase (contains space)
  entries.push(makeEntry(nextId++, 'ކަރަ ނަމަ'));
  // 3. Too short (< 3 base consonants)
  entries.push(makeEntry(nextId++, 'ކަރަ'));
  // 4. Extended dotted consonant (ޤ)
  entries.push(makeEntry(nextId++, 'ޤަރަނަ'));

  // Sanity check unused famA reference
  expect(famA.length).toBe(7);

  return entries;
}

describe('Spelling Bee (Bas-Koshaaru) engine', () => {
  it('extractBaseConsonants strips all fili marks and preserves base consonants', () => {
    expect(extractBaseConsonants('ކަނޑު')).toEqual(['ކ', 'ނ', 'ޑ']);
    expect(extractBaseConsonants('ދިވެހިބަސް')).toEqual(['ދ', 'ވ', 'ހ', 'ބ', 'ސ']);
    expect(extractBaseConsonants('ކނޑ')).toEqual(['ކ', 'ނ', 'ޑ']);
    expect(extractBaseConsonants('މާލެ')).toEqual(['މ', 'ލ']);
    expect(extractBaseConsonants('')).toEqual([]);
  });

  it('scores 3-consonant, 4+ consonant, and pangram words accurately', () => {
    expect(scoreSpellingBeeWord(2, false)).toBe(0);
    expect(scoreSpellingBeeWord(3, false)).toBe(1);
    expect(scoreSpellingBeeWord(4, false)).toBe(4);
    expect(scoreSpellingBeeWord(6, false)).toBe(6);
    expect(scoreSpellingBeeWord(7, false)).toBe(7);
    expect(scoreSpellingBeeWord(7, true)).toBe(14);
    expect(scoreSpellingBeeWord(9, true)).toBe(16);
  });

  it('computes all 5 rank tiers (Novice, Skilled, Scholar, Genius, Queen Bee)', () => {
    const maxScore = 100;

    const r0 = getSpellingBeeRank(0, maxScore);
    expect(r0.key).toBe('novice');
    expect(r0.nextRankKey).toBe('skilled');
    expect(r0.pointsToNext).toBe(15);

    const r14 = getSpellingBeeRank(14, maxScore);
    expect(r14.key).toBe('novice');
    expect(r14.pointsToNext).toBe(1);

    const r15 = getSpellingBeeRank(15, maxScore);
    expect(r15.key).toBe('skilled');
    expect(r15.nextRankKey).toBe('scholar');
    expect(r15.pointsToNext).toBe(20);

    const r35 = getSpellingBeeRank(35, maxScore);
    expect(r35.key).toBe('scholar');
    expect(r35.nextRankKey).toBe('genius');
    expect(r35.pointsToNext).toBe(30);

    const r65 = getSpellingBeeRank(65, maxScore);
    expect(r65.key).toBe('genius');
    expect(r65.nextRankKey).toBe('queen_bee');
    expect(r65.pointsToNext).toBe(35);

    const r100 = getSpellingBeeRank(100, maxScore);
    expect(r100.key).toBe('queen_bee');
    expect(r100.nextRankKey).toBeNull();
    expect(r100.pointsToNext).toBe(0);
    expect(r100.progressPct).toBe(100);

    // Ensure zero blank ޱ (U+07B1) in any rank Dhivehi label
    for (const s of [0, 15, 35, 65, 100]) {
      expect(getSpellingBeeRank(s, maxScore).labelDv).not.toContain('\u07B1');
    }
  });

  it('generates deterministic daily hives and seeded practice hives with 20..80 words, >=1 pangram, and zero ޱ', () => {
    const corpus = buildSyntheticCorpus();
    const daily1 = generateSpellingBeeHive(corpus, '2026-12-28', {
      practice: false,
      minWords: 20,
      maxWords: 80,
    });
    const daily2 = generateSpellingBeeHive(corpus, '2026-12-28', {
      practice: false,
      minWords: 20,
      maxWords: 80,
    });

    expect(daily1).not.toBeNull();
    expect(daily1).toEqual(daily2);

    const hive = daily1!;
    expect(hive.isPractice).toBe(false);
    expect(hive.outerLetters).toHaveLength(6);
    expect(hive.words.length).toBeGreaterThanOrEqual(20);
    expect(hive.words.length).toBeLessThanOrEqual(80);
    expect(hive.pangramIds.length).toBeGreaterThanOrEqual(1);
    expect(hive.maxScore).toBeGreaterThan(0);

    // All 7 hive letters must be unique primary consonants and NEVER ޱ
    const primarySet = new Set<string>(THAANA_PRIMARY_CONSONANTS);
    const allSeven = [hive.centerLetter, ...hive.outerLetters];
    expect(new Set(allSeven).size).toBe(7);
    for (const ch of allSeven) {
      expect(primarySet.has(ch)).toBe(true);
      expect(ch).not.toBe('\u07B1');
    }

    // Verify canonical deduplication kept the higher-referenced 'ކުރަނީ' if signature 'ކރނ' is present
    const krnWord = hive.words.find((w) => w.baseSignature === 'ކރނ');
    if (krnWord) {
      expect(krnWord.headword).toBe('ކުރަނީ');
      expect(krnWord.enGloss).toBe('preferred duplicate');
    }

    // Practice mode with different seeds should be deterministic per seed
    const practiceA1 = generateSpellingBeeHive(corpus, '2026-12-28', {
      practice: true,
      seed: 101,
      minWords: 20,
      maxWords: 80,
    });
    const practiceA2 = generateSpellingBeeHive(corpus, '2026-12-28', {
      practice: true,
      seed: 101,
      minWords: 20,
      maxWords: 80,
    });
    expect(practiceA1).not.toBeNull();
    expect(practiceA1).toEqual(practiceA2);
    expect(practiceA1!.isPractice).toBe(true);
  });

  it('validates guesses across too_short, missing_center, invalid_letter, not_in_list, already_found, and fili-insensitive matches', () => {
    const corpus = buildSyntheticCorpus();
    const hive = generateSpellingBeeHive(corpus, '2026-12-28', {
      minWords: 20,
      maxWords: 80,
    })!;
    expect(hive).not.toBeNull();

    const targetWord = hive.words.find((w) => !w.isPangram) ?? hive.words[0];
    const pangramWord = hive.words.find((w) => w.isPangram)!;
    const found = new Set<number>();

    // too_short
    expect(matchSpellingBeeGuess(hive, hive.centerLetter + hive.outerLetters[0], found)).toEqual({
      ok: false,
      reason: 'too_short',
    });

    // missing_center (3 outer letters without center)
    const noCenterGuess =
      hive.outerLetters[0] + hive.outerLetters[1] + hive.outerLetters[2];
    expect(matchSpellingBeeGuess(hive, noCenterGuess, found)).toEqual({
      ok: false,
      reason: 'missing_center',
    });

    // invalid_letter (a consonant not in the hive)
    const outsideLetter = THAANA_PRIMARY_CONSONANTS.find(
      (c) => c !== hive.centerLetter && !hive.outerLetters.includes(c)
    )!;
    expect(
      matchSpellingBeeGuess(
        hive,
        hive.centerLetter + hive.outerLetters[0] + outsideLetter,
        found
      )
    ).toEqual({
      ok: false,
      reason: 'invalid_letter',
    });

    // not_in_list (valid hive letters including center, not a real word)
    const nonsense = hive.centerLetter.repeat(5);
    expect(matchSpellingBeeGuess(hive, nonsense, found)).toEqual({
      ok: false,
      reason: 'not_in_list',
    });

    // valid match WITHOUT fili (base consonants only)
    const bareMatch = matchSpellingBeeGuess(hive, targetWord.baseSignature, found);
    expect(bareMatch.ok).toBe(true);
    if (bareMatch.ok) {
      expect(bareMatch.word.id).toBe(targetWord.id);
      expect(bareMatch.points).toBe(targetWord.points);
    }

    // valid match WITH fili (full vocalized headword or different fili)
    const vocalizedMatch = matchSpellingBeeGuess(hive, targetWord.headword, found);
    expect(vocalizedMatch.ok).toBe(true);
    if (vocalizedMatch.ok) {
      expect(vocalizedMatch.word.id).toBe(targetWord.id);
    }

    // pangram match
    const pangramMatch = matchSpellingBeeGuess(hive, pangramWord.baseSignature, found);
    expect(pangramMatch.ok).toBe(true);
    if (pangramMatch.ok) {
      expect(pangramMatch.isPangram).toBe(true);
      expect(pangramMatch.points).toBe(pangramWord.points);
    }

    // already_found
    found.add(targetWord.id);
    const dupMatch = matchSpellingBeeGuess(hive, targetWord.baseSignature, found);
    expect(dupMatch.ok).toBe(false);
    if (!dupMatch.ok) {
      expect(dupMatch.reason).toBe('already_found');
    }
  });

  it('builds bilingual EN and DV share text without ޱ and exports meta keys/default stats', () => {
    const corpus = buildSyntheticCorpus();
    const hive = generateSpellingBeeHive(corpus, '2026-12-28', {
      minWords: 20,
      maxWords: 80,
    })!;
    const pangram = hive.words.find((w) => w.isPangram)!;

    const shareEn = buildSpellingBeeShareText(hive, [pangram.id], pangram.points, 'en');
    expect(shareEn).toContain('Bas-Koshaaru 2026-12-28');
    expect(shareEn).toContain(`[${hive.centerLetter}]`);
    expect(shareEn).toContain(`Pangrams: 1 / ${hive.pangramIds.length}`);

    const shareDv = buildSpellingBeeShareText(hive, [pangram.id], pangram.points, 'dv');
    expect(shareDv).toContain('ބަސް-ކޮށާރު 2026-12-28');
    expect(shareDv).toContain(`[${hive.centerLetter}]`);
    expect(shareDv).not.toContain('\u07B1');

    expect(DEFAULT_SPELLING_BEE_STATS.played).toBe(0);
    expect(SPELLING_BEE_META_KEYS.stats).toBe('spelling_bee_stats');
    expect(SPELLING_BEE_META_KEYS.dailyForDate('2026-12-28')).toBe(
      'spelling_bee_daily_2026-12-28'
    );
  });

  it('falls back deterministically on tiny corpora and returns null when no pangram exists', () => {
    const tiny = [
      makeEntry(1, 'ކަރަނަމަލަސަދު'),
      makeEntry(2, 'ކަރަން'),
      makeEntry(3, 'ކަމަލު'),
    ];
    const hive = generateSpellingBeeHive(tiny, '2026-12-28', {
      minWords: 20,
      maxWords: 80,
    });
    expect(hive).not.toBeNull();
    expect(hive!.pangramIds).toEqual([1]);
    expect(hive!.words.length).toBeGreaterThanOrEqual(1);

    const noPangram = [makeEntry(1, 'ކަރަން'), makeEntry(2, 'މަލަސަ')];
    expect(generateSpellingBeeHive(noPangram, '2026-12-28')).toBeNull();
  });
});
