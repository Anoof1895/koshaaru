import { describe, expect, it } from 'vitest';
import type { CategoryTag, DictionaryEntry } from '../src/types/dictionary.ts';
import {
  DEFAULT_TOPIC_QUIZ_STATS,
  buildQuizQuestions,
  buildTopicQuizShareText,
  isEligibleQuizEntry,
  normalizeQuizGloss,
  recordTopicQuizStats,
} from '../src/lib/topicQuiz.ts';

function makeEntry(
  id: number,
  overrides: Partial<DictionaryEntry> = {}
): DictionaryEntry {
  return {
    id,
    headword: `ދޯނި${id}`,
    romanized: `dhoni${id}`,
    graphemeCount: 2,
    wordclasses: ['ނ'],
    inferredWordclass: null,
    senses: ['ދަތުރުކުރާ އުޅަނދެއް'],
    enGloss: `Boat ${id}`,
    categories: ['maritime'],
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

describe('Topic Speed Quiz engine', () => {
  describe('isEligibleQuizEntry', () => {
    it('accepts valid single-word entries with graphemeCount >= 2, enGloss 2..55 chars, and senses', () => {
      expect(isEligibleQuizEntry(makeEntry(1))).toBe(true);
      expect(
        isEligibleQuizEntry(
          makeEntry(2, { enGloss: '  ok  ' }) // trimmed length 2
        )
      ).toBe(true);
      expect(
        isEligibleQuizEntry(
          makeEntry(3, { enGloss: 'a'.repeat(55) }) // exact upper bound 55
        )
      ).toBe(true);
    });

    it('rejects multi-word headwords containing spaces', () => {
      expect(
        isEligibleQuizEntry(makeEntry(1, { headword: 'މަސް ދޯނި' }))
      ).toBe(false);
      expect(
        isEligibleQuizEntry(makeEntry(2, { headword: '   ' }))
      ).toBe(false);
    });

    it('rejects entries with graphemeCount < 2', () => {
      expect(isEligibleQuizEntry(makeEntry(1, { graphemeCount: 1 }))).toBe(false);
      expect(isEligibleQuizEntry(makeEntry(2, { graphemeCount: 0 }))).toBe(false);
    });

    it('rejects missing, too-short, or too-long enGloss', () => {
      expect(isEligibleQuizEntry(makeEntry(1, { enGloss: undefined }))).toBe(false);
      expect(isEligibleQuizEntry(makeEntry(2, { enGloss: 'a' }))).toBe(false);
      expect(isEligibleQuizEntry(makeEntry(3, { enGloss: '  x  ' }))).toBe(false);
      expect(isEligibleQuizEntry(makeEntry(4, { enGloss: 'a'.repeat(56) }))).toBe(false);
    });

    it('rejects entries with empty senses', () => {
      expect(isEligibleQuizEntry(makeEntry(1, { senses: [] }))).toBe(false);
    });
  });

  describe('buildQuizQuestions', () => {
    const samplePool: DictionaryEntry[] = [
      makeEntry(1, { headword: 'ދޯނި', enGloss: 'Traditional boat', categories: ['maritime'] }),
      makeEntry(2, { headword: 'ރިޔާ', enGloss: 'Sail', categories: ['maritime'] }),
      makeEntry(3, { headword: 'ނަގިލި', enGloss: 'Anchor', categories: ['maritime'] }),
      makeEntry(4, { headword: 'ފަޅު', enGloss: 'Lagoon', categories: ['maritime'] }),
      makeEntry(5, { headword: 'ކަނޑު', enGloss: 'Ocean', categories: ['maritime'] }),
      makeEntry(6, { headword: 'މަސް', enGloss: 'Fish', categories: ['marine'] }),
      makeEntry(7, { headword: 'ކަހަނބު', enGloss: 'Turtle', categories: ['marine'] }),
      makeEntry(8, { headword: 'މުރަކަ', enGloss: 'Coral', categories: ['marine'] }),
      makeEntry(9, { headword: 'ފަރު', enGloss: 'Reef', categories: ['marine'] }),
      makeEntry(10, { headword: 'ރުއް', enGloss: 'Coconut palm', categories: ['flora'] }),
      makeEntry(11, { headword: 'ގަސް', enGloss: 'Tree', categories: ['flora'] }),
      makeEntry(12, { headword: 'މާ', enGloss: 'Flower', categories: ['flora'] }),
    ];

    it('generates 4 unique-id and unique-normalized-gloss options with valid correctIndex', () => {
      const poolWithDuplicateGlosses: DictionaryEntry[] = [
        ...samplePool,
        makeEntry(101, {
          headword: 'އޮޑި',
          enGloss: '  traditional boat ',
          categories: ['maritime'],
        }),
        makeEntry(102, {
          headword: 'ބޮއްކުރާ',
          enGloss: 'SAIL',
          categories: ['maritime'],
        }),
      ];

      const questions = buildQuizQuestions(
        poolWithDuplicateGlosses,
        'all',
        'dv-en',
        10,
        42
      );

      expect(questions.length).toBe(10);
      for (const q of questions) {
        expect(q.options).toHaveLength(4);
        expect(q.correctIndex).toBeGreaterThanOrEqual(0);
        expect(q.correctIndex).toBeLessThan(4);
        expect(q.options[q.correctIndex].id).toBe(q.entry.id);

        const uniqueIds = new Set(q.options.map((o) => o.id));
        expect(uniqueIds.size).toBe(4);

        const uniqueGlosses = new Set(
          q.options.map((o) => normalizeQuizGloss(o.enGloss))
        );
        expect(uniqueGlosses.size).toBe(4);
      }
    });

    it('supports dv-en, en-dv, and mixed directions accurately', () => {
      const dvEn = buildQuizQuestions(samplePool, 'all', 'dv-en', 8, 123);
      expect(dvEn.length).toBe(8);
      expect(dvEn.every((q) => q.direction === 'dv-en')).toBe(true);

      const enDv = buildQuizQuestions(samplePool, 'all', 'en-dv', 8, 123);
      expect(enDv.length).toBe(8);
      expect(enDv.every((q) => q.direction === 'en-dv')).toBe(true);

      const mixed = buildQuizQuestions(samplePool, 'all', 'mixed', 8, 123);
      expect(mixed.length).toBe(8);
      const dirs = new Set(mixed.map((q) => q.direction));
      expect(dirs.has('dv-en')).toBe(true);
      expect(dirs.has('en-dv')).toBe(true);
    });

    it('is deterministic when seed is provided and varies with different seeds', () => {
      const runA = buildQuizQuestions(samplePool, 'all', 'mixed', 10, 2026);
      const runB = buildQuizQuestions(samplePool, 'all', 'mixed', 10, 2026);
      const runC = buildQuizQuestions(samplePool, 'all', 'mixed', 10, 9999);

      expect(runA).toEqual(runB);
      expect(runA.map((q) => q.entry.id)).not.toEqual(runC.map((q) => q.entry.id));
    });

    it('prefers same-category distractors and falls back to other eligible entries when needed', () => {
      // Maritime has 5 distinct entries -> all 4 options should come from maritime
      const maritimeQs = buildQuizQuestions(samplePool, 'maritime', 'dv-en', 5, 77);
      expect(maritimeQs.length).toBe(5);
      for (const q of maritimeQs) {
        expect(q.topic).toBe('maritime');
        expect(q.options.every((opt) => opt.categories.includes('maritime'))).toBe(true);
      }

      // Flora has only 3 entries -> needs 1 fallback distractor from another category
      const floraQs = buildQuizQuestions(samplePool, 'flora', 'dv-en', 3, 77);
      expect(floraQs.length).toBe(3);
      for (const q of floraQs) {
        expect(q.topic).toBe('flora');
        expect(q.entry.categories.includes('flora')).toBe(true);
        expect(q.options).toHaveLength(4);
        const floraCount = q.options.filter((o) =>
          o.categories.includes('flora' as CategoryTag)
        ).length;
        expect(floraCount).toBe(3);
      }
    });

    it('returns an empty array when fewer than 4 eligible entries exist or count <= 0', () => {
      const tiny = samplePool.slice(0, 3);
      expect(buildQuizQuestions(tiny, 'all', 'dv-en', 5, 1)).toEqual([]);
      expect(buildQuizQuestions(samplePool, 'all', 'dv-en', 0, 1)).toEqual([]);
      expect(buildQuizQuestions(samplePool, 'weather', 'dv-en', 5, 1)).toEqual([]);
    });
  });

  describe('buildTopicQuizShareText', () => {
    it('formats Sprint share text with topic, mode, score, percentage, and max streak', () => {
      const text = buildTopicQuizShareText('Boats & Sea', 'sprint10', 8, 10, 5);
      expect(text).toContain('Boats & Sea');
      expect(text).toContain('10-Question Sprint');
      expect(text).toContain('8/10');
      expect(text).toContain('80%');
      expect(text).toContain('5');
      expect(text).toContain('🟩');
    });

    it('formats Blitz share text and handles zero total safely', () => {
      const blitz = buildTopicQuizShareText('All Topics Mix', 'blitz60', 18, 20, 9);
      expect(blitz).toContain('All Topics Mix');
      expect(blitz).toContain('60s Blitz');
      expect(blitz).toContain('18/20');
      expect(blitz).toContain('90%');
      expect(blitz).toContain('9');

      const zero = buildTopicQuizShareText('Food & Cooking', 'blitz60', 0, 0, 0);
      expect(zero).toContain('0/0 (0%)');
      expect(zero).not.toContain('NaN');
    });
  });

  describe('recordTopicQuizStats', () => {
    it('updates played counts, best scores, streaks, totals, and per-topic stats', () => {
      const afterSprint = recordTopicQuizStats(
        DEFAULT_TOPIC_QUIZ_STATS,
        'maritime',
        'sprint10',
        9,
        10,
        6
      );
      expect(afterSprint.played).toBe(1);
      expect(afterSprint.bestSprint10).toBe(9);
      expect(afterSprint.bestBlitz60).toBe(0);
      expect(afterSprint.bestStreak).toBe(6);
      expect(afterSprint.totalCorrect).toBe(9);
      expect(afterSprint.totalAnswered).toBe(10);
      expect(afterSprint.byTopic?.maritime).toEqual({ bestScore: 9, played: 1 });

      const afterBlitz = recordTopicQuizStats(
        afterSprint,
        'maritime',
        'blitz60',
        17,
        20,
        11
      );
      expect(afterBlitz.played).toBe(2);
      expect(afterBlitz.bestSprint10).toBe(9);
      expect(afterBlitz.bestBlitz60).toBe(17);
      expect(afterBlitz.bestStreak).toBe(11);
      expect(afterBlitz.totalCorrect).toBe(26);
      expect(afterBlitz.totalAnswered).toBe(30);
      expect(afterBlitz.byTopic?.maritime).toEqual({ bestScore: 17, played: 2 });
    });
  });
});
