import { describe, expect, it } from 'vitest';
import {
  CATEGORY_KEYS,
  CATEGORY_META,
  DIALECT_LABELS,
  SORT_MODE_LABELS,
  WORDCLASS_LABELS,
  categoryToDeckKey,
  customToDeckKey,
  deckKeyToCategory,
  deckKeyToCustomId,
  formatBiLabel,
  formatCount,
  getDeckBiLabel,
  getUiDirection,
  isCustomDeckKey,
  nextUiLanguage,
  t,
} from '../src/lib/labels.ts';
import { formatInterval } from '../src/lib/date.ts';

describe('UI language modes, directionality, pluralization, and category labels', () => {
  it('returns clean English-only labels in en mode without Dhivehi text', () => {
    expect(formatBiLabel(WORDCLASS_LABELS['ނ'], 'en')).toBe('Noun');
    expect(formatBiLabel(WORDCLASS_LABELS['މ'], 'en')).toBe('Verb');
    expect(formatBiLabel(DIALECT_LABELS.addu, 'en')).toBe('Addu Dialect');
    expect(t('މިއަދުގެ ކުރިއެރުން', "Today's Progress", 'en')).toBe("Today's Progress");
  });

  it('returns Dhivehi-only in dv mode and clean English in en mode', () => {
    expect(formatBiLabel(WORDCLASS_LABELS['ނ'], 'dv')).toBe('ނަން');
    expect(formatBiLabel(WORDCLASS_LABELS['ނ'], 'en')).toBe('Noun');
  });

  it('provides bilingual labels for all 12 Maldivian categories and Topic Study Decks', () => {
    expect(CATEGORY_KEYS).toHaveLength(12);
    for (const cat of CATEGORY_KEYS) {
      const meta = CATEGORY_META[cat];
      expect(meta.label.en.length).toBeGreaterThan(2);
      expect(meta.label.dv.length).toBeGreaterThan(2);
      const deckKey = categoryToDeckKey(cat);
      expect(deckKeyToCategory(deckKey)).toBe(cat);
      expect(formatBiLabel(getDeckBiLabel(deckKey), 'en')).toBe(meta.label.en);
    }
  });

  it('uses ltr direction for en mode and rtl for dv', () => {
    expect(getUiDirection('en')).toBe('ltr');
    expect(getUiDirection('dv')).toBe('rtl');
  });

  it('toggles cleanly between en and dv UI language modes', () => {
    expect(nextUiLanguage('dv')).toBe('en');
    expect(nextUiLanguage('en')).toBe('dv');
  });

  it('pluralizes counts properly (1 day vs 0/2 days)', () => {
    expect(formatCount(0, 'day')).toBe('0 days');
    expect(formatCount(1, 'day')).toBe('1 day');
    expect(formatCount(5, 'day')).toBe('5 days');
    expect(formatCount(1, 'result')).toBe('1 result');
    expect(formatCount(3, 'result')).toBe('3 results');
  });

  it('formats FSRS intervals in en and dv modes', () => {
    const now = new Date('2026-11-13T00:00:00.000Z');
    const oneDay = new Date('2026-11-14T00:00:00.000Z');
    const fourDays = new Date('2026-11-17T00:00:00.000Z');
    expect(formatInterval(now, oneDay, 'en')).toBe('1 day');
    expect(formatInterval(now, fourDays, 'en')).toBe('4 days');
    expect(formatInterval(now, oneDay, 'dv')).toBe('1 ދުވަސް');
  });

  it('uses A–Z (EN) and ހ–ޗ (DV) sort labels without blank ޱ glyph', () => {
    expect(formatBiLabel(SORT_MODE_LABELS.popular, 'en')).toBe('Popular');
    expect(formatBiLabel(SORT_MODE_LABELS.alpha, 'en')).toBe('A–Z');
    expect(formatBiLabel(SORT_MODE_LABELS.alpha, 'dv')).toBe('ހ–ޗ');
    expect(formatBiLabel(SORT_MODE_LABELS.random, 'en')).toBe('Random');
    for (const label of Object.values(SORT_MODE_LABELS)) {
      expect(label.en).not.toContain('ޱ');
      expect(label.dv).not.toContain('ޱ');
    }
  });

  it('handles custom deck keys and custom deck labels cleanly', () => {
    const key = customToDeckKey('deck_maritime');
    expect(key).toBe('custom:deck_maritime');
    expect(isCustomDeckKey(key)).toBe(true);
    expect(isCustomDeckKey('curated')).toBe(false);
    expect(deckKeyToCustomId(key)).toBe('deck_maritime');
    expect(
      formatBiLabel(
        getDeckBiLabel(key, [{ id: 'deck_maritime', name: 'Sea Words' }]),
        'en'
      )
    ).toBe('Sea Words');
    expect(formatBiLabel(getDeckBiLabel(key), 'en')).toBe('Custom Deck');
  });
});
