import { describe, expect, it } from 'vitest';
import {
  THAANA_BASE_CONSONANTS,
  THAANA_FILI,
  compareThaanaHeadwords,
  latinToThaanaPhonetic,
  normalizeLatinQuery,
  romanizeThaana,
  segmentGraphemes,
  splitGrapheme,
} from '../src/lib/thaana.ts';

describe('Thaana linguistic utilities', () => {
  it('segments Thaana graphemes into Akuru+Fili syllables', () => {
    expect(segmentGraphemes('ދިވެހި')).toEqual(['ދި', 'ވެ', 'ހި']);
    expect(segmentGraphemes('ހަހަރުވެތި')).toEqual(['ހަ', 'ހަ', 'ރު', 'ވެ', 'ތި']);
    expect(segmentGraphemes('ލޯބި')).toEqual(['ލޯ', 'ބި']);
  });

  it('splits grapheme into base consonant and fili', () => {
    expect(splitGrapheme('ލޯ')).toEqual({ base: 'ލ', fili: 'ޯ' });
    expect(splitGrapheme('ން')).toEqual({ base: 'ނ', fili: 'ް' });
    expect(splitGrapheme('ހ')).toEqual({ base: 'ހ', fili: '' });
  });

  it('romanizes Thaana and normalizes Latin search queries consistently', () => {
    expect(romanizeThaana('ލޯބި')).toBe('loabi');
    expect(romanizeThaana('ދިވެހި')).toBe('dhivehi');
    expect(normalizeLatinQuery('loabi')).toBe(normalizeLatinQuery('lobi'));
    expect(normalizeLatinQuery('dhivehi')).toBe(normalizeLatinQuery('divehi'));
  });

  it('converts phonetic Latin text to Thaana IME', () => {
    expect(latinToThaanaPhonetic('dhivehi')).toBe('ދިވެހި');
    expect(latinToThaanaPhonetic('loabi')).toBe('ލޯބި');
    expect(latinToThaanaPhonetic('haharu ')).toBe('ހަހަރު ');
    expect(latinToThaanaPhonetic('kan ')).toBe('ކަން ');
  });

  it('compares Thaana headwords in authentic Maldivian collation order (including ޱ before fili)', () => {
    expect(compareThaanaHeadwords('ލޯބި', 'ލޯބި')).toBe(0);
    expect(compareThaanaHeadwords('ހަހަރު', 'ލޯބި')).toBeLessThan(0);
    expect(compareThaanaHeadwords('ކަ', 'ކަރާ')).toBeLessThan(0);

    // ޱ (U+07B1) must collate as the last base consonant, BEFORE all fili (U+07A6..U+07B0)
    expect(compareThaanaHeadwords('ޥ', 'ޱ')).toBeLessThan(0);
    expect(compareThaanaHeadwords('ޱ', 'ަ')).toBeLessThan(0);
    expect(compareThaanaHeadwords('ޱ', 'ް')).toBeLessThan(0);
    expect(compareThaanaHeadwords('ކޱ', 'ކަ')).toBeLessThan(0);

    // Full consonant + fili sequence sorts strictly in authentic order
    const fullOrder = [...THAANA_BASE_CONSONANTS, ...THAANA_FILI];
    const reversed = [...fullOrder].reverse();
    expect(reversed.sort(compareThaanaHeadwords)).toEqual(fullOrder);

    // Fili ordering on the same base consonant
    expect(['ކް', 'ކޯ', 'ކަ', 'ކާ', 'ކި'].sort(compareThaanaHeadwords)).toEqual([
      'ކަ',
      'ކާ',
      'ކި',
      'ކޯ',
      'ކް',
    ]);

    // Non-Thaana characters fall back to code point order
    expect(compareThaanaHeadwords('apple', 'banana')).toBeLessThan(0);
    expect(compareThaanaHeadwords(' ', 'ހ')).toBeLessThan(0);
  });
});
