import { describe, expect, it } from 'vitest';
import type { CategoryTag, GamePools } from '../src/types/dictionary.ts';
import type { StoredSrsCard } from '../src/lib/fsrs.ts';
import { CATEGORY_KEYS } from '../src/lib/labels.ts';
import {
  buildActivityHeatmap,
  computeProgressDashboard,
  incrementActivityLog,
  type ActivityLogMap,
} from '../src/lib/progressStats.ts';
import {
  PROGRESS_CARD_HEIGHT,
  PROGRESS_CARD_WIDTH,
  buildProgressCardFilename,
} from '../src/lib/progressCardCanvas.ts';

function makeSrsCard(entryId: number): StoredSrsCard {
  return {
    entryId,
    stability: 4.2,
    difficulty: 5.0,
    state: 2,
    scheduleStatus: 'review',
    dueAt: '2026-12-30T00:00:00.000Z',
    lastReviewAt: '2026-12-28T00:00:00.000Z',
    cardId: entryId,
    reps: 2,
    lapses: 0,
    scheduledDays: 4,
    learningStep: 0,
    addedAt: '2026-12-20T00:00:00.000Z',
  };
}

function makePools(
  overrides: Partial<Record<CategoryTag, number[]>> = {},
  deckOverrides: Partial<GamePools['deckPools']> = {}
): GamePools {
  const categoryPools = {} as Record<CategoryTag, number[]>;
  CATEGORY_KEYS.forEach((cat, idx) => {
    const base = (idx + 1) * 1000;
    categoryPools[cat] =
      overrides[cat] ?? Array.from({ length: 20 }, (_, i) => base + i + 1);
  });

  return {
    dailyCuratedIds: [1001, 1002, 1003],
    deckPools: {
      honorific: deckOverrides.honorific ?? Array.from({ length: 15 }, (_, i) => 50001 + i),
      dialect: deckOverrides.dialect ?? Array.from({ length: 15 }, (_, i) => 60001 + i),
      figurative: deckOverrides.figurative ?? Array.from({ length: 10 }, (_, i) => 70001 + i),
      proverb: deckOverrides.proverb ?? Array.from({ length: 10 }, (_, i) => 80001 + i),
    },
    categoryPools,
    wordle4AnswerIds: [1001],
    wordle4ValidIds: [1001],
    clueChallengeIds: [1001],
  };
}

describe('progressStats', () => {
  describe('incrementActivityLog', () => {
    it('increments existing and new date entries immutably', () => {
      const initial: ActivityLogMap = { '2026-12-27': 3 };
      const after1 = incrementActivityLog(initial, '2026-12-28');
      expect(initial['2026-12-28']).toBeUndefined();
      expect(after1).toEqual({ '2026-12-27': 3, '2026-12-28': 1 });

      const after2 = incrementActivityLog(after1, '2026-12-28', 4);
      expect(after2['2026-12-28']).toBe(5);
      expect(after1['2026-12-28']).toBe(1);
    });

    it('ignores invalid date keys and non-positive deltas', () => {
      const initial: ActivityLogMap = { '2026-12-28': 2 };
      expect(incrementActivityLog(initial, 'not-a-date', 3)).toEqual(initial);
      expect(incrementActivityLog(initial, '2026-02-30', 1)).toEqual(initial);
      expect(incrementActivityLog(initial, '2026-12-28', 0)).toEqual(initial);
      expect(incrementActivityLog(initial, '2026-12-28', -5)).toEqual(initial);
    });
  });

  describe('buildActivityHeatmap', () => {
    it('builds an exact 16-week (112-day) grid ending on todayKey with zero DST drift', () => {
      // Crosses March DST boundary and 2024 leap day (2024-02-29)
      const log: ActivityLogMap = {
        '2024-02-29': 1,
        '2024-03-10': 3,
        '2024-04-01': 7,
        '2024-04-15': 14,
      };
      const cells = buildActivityHeatmap(log, '2024-04-15', 16);
      expect(cells).toHaveLength(112);
      expect(cells[cells.length - 1].dateKey).toBe('2024-04-15');
      expect(cells[0].dateKey).toBe('2023-12-26');
      expect(cells[0].weekIndex).toBe(0);
      expect(cells[111].weekIndex).toBe(15);

      // Verify exact 1-day spacing across every adjacent pair
      for (let i = 1; i < cells.length; i++) {
        const prevMs = Date.parse(`${cells[i - 1].dateKey}T00:00:00Z`);
        const currMs = Date.parse(`${cells[i].dateKey}T00:00:00Z`);
        expect(currMs - prevMs).toBe(86_400_000);
      }

      // Leap day preserved & intensity buckets accurate
      const leapCell = cells.find((c) => c.dateKey === '2024-02-29');
      expect(leapCell).toBeDefined();
      expect(leapCell?.count).toBe(1);
      expect(leapCell?.level).toBe(1);

      expect(cells.find((c) => c.dateKey === '2024-03-10')?.level).toBe(2);
      expect(cells.find((c) => c.dateKey === '2024-04-01')?.level).toBe(3);
      expect(cells.find((c) => c.dateKey === '2024-04-15')?.level).toBe(4);
      expect(cells.find((c) => c.dateKey === '2024-01-01')?.level).toBe(0);
    });

    it('maps intensity levels 0..4 accurately across boundary counts', () => {
      const log: ActivityLogMap = {
        '2026-12-22': 0,
        '2026-12-23': 1,
        '2026-12-24': 2,
        '2026-12-25': 3,
        '2026-12-26': 5,
        '2026-12-27': 6,
        '2026-12-28': 11,
      };
      const cells = buildActivityHeatmap(log, '2026-12-28', 1);
      expect(cells).toHaveLength(7);
      expect(cells.map((c) => c.level)).toEqual([0, 1, 1, 2, 2, 3, 4]);
    });
  });

  describe('computeProgressDashboard', () => {
    it('computes per-topic mastery across all 12 CATEGORY_KEYS with known/SRS union deduplication', () => {
      const pools = makePools({
        maritime: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        marine: [11, 12, 13, 14],
      });

      const dashboard = computeProgressDashboard({
        todayKey: '2026-12-28',
        knownIds: [1, 2, 3, 11],
        // Entry 3 overlaps with knownIds; entry 4 & 5 are SRS-only
        srsCards: [makeSrsCard(3), makeSrsCard(4), makeSrsCard(5), makeSrsCard(12)],
        gamePools: pools,
      });

      expect(dashboard.topicMastery).toHaveLength(12);
      expect(dashboard.topicMastery.map((t) => t.category)).toEqual(CATEGORY_KEYS);

      const maritime = dashboard.topicMastery.find((t) => t.category === 'maritime')!;
      expect(maritime.totalInTopic).toBe(10);
      expect(maritime.knownCount).toBe(3);
      expect(maritime.srsCount).toBe(3);
      expect(maritime.masteredCount).toBe(5);
      expect(maritime.pct).toBe(50);

      const marine = dashboard.topicMastery.find((t) => t.category === 'marine')!;
      expect(marine.totalInTopic).toBe(4);
      expect(marine.masteredCount).toBe(2);
      expect(marine.pct).toBe(50);

      expect(dashboard.totalKnown).toBe(4);
      expect(dashboard.totalInSrs).toBe(4);
      expect(dashboard.totalMastered).toBe(7);
    });

    it('aggregates all 5 arcade games cleanly including null/missing stats', () => {
      const empty = computeProgressDashboard({
        todayKey: '2026-12-28',
        knownIds: [],
        srsCards: [],
      });
      expect(empty.games.totalGamesPlayed).toBe(0);
      expect(empty.games.distinctGamesPlayed).toBe(0);
      expect(empty.games.totalWins).toBe(0);
      expect(empty.games.quiz.accuracyPct).toBe(0);

      const full = computeProgressDashboard({
        todayKey: '2026-12-28',
        knownIds: [],
        srsCards: [],
        wordleStats: {
          played: 10,
          won: 8,
          currentStreak: 3,
          maxStreak: 5,
          lastPlayedDate: '2026-12-28',
        },
        clueStats: {
          played: 4,
          won: 3,
          currentStreak: 2,
          maxStreak: 2,
          lastPlayedDate: '2026-12-28',
        },
        topicQuizStats: {
          played: 6,
          bestSprint10: 9,
          bestBlitz60: 18,
          bestStreak: 11,
          totalCorrect: 45,
          totalAnswered: 50,
        },
        pathfinderStats: {
          played: 5,
          won: 5,
          currentStreak: 5,
          maxStreak: 5,
          lastPlayedDate: '2026-12-28',
        },
        spellingBeeStats: {
          played: 3,
          bestScore: 84,
          totalWordsFound: 22,
          pangramsFound: 2,
          currentStreak: 3,
          maxStreak: 4,
          lastPlayedDate: '2026-12-28',
        },
      });

      expect(full.games.totalGamesPlayed).toBe(28);
      expect(full.games.totalWins).toBe(16);
      expect(full.games.distinctGamesPlayed).toBe(5);
      expect(full.games.bestStreakAcrossGames).toBe(11);
      expect(full.games.wordle.winRatePct).toBe(80);
      expect(full.games.clue.winRatePct).toBe(75);
      expect(full.games.quiz.accuracyPct).toBe(90);
      expect(full.games.pathfinder.winRatePct).toBe(100);
      expect(full.games.spellingBee.totalWordsFound).toBe(22);
      expect(full.games.spellingBee.pangramsFound).toBe(2);
    });

    it('calculates active days, total actions, and longest active streak across gaps', () => {
      const activityLog: ActivityLogMap = {
        // 5-day streak earlier in the 16-week window
        '2026-11-01': 2,
        '2026-11-02': 4,
        '2026-11-03': 1,
        '2026-11-04': 3,
        '2026-11-05': 5,
        // 3-day current streak ending today
        '2026-12-26': 2,
        '2026-12-27': 6,
        '2026-12-28': 1,
      };

      const dashboard = computeProgressDashboard({
        todayKey: '2026-12-28',
        knownIds: [],
        srsCards: [],
        activityLog,
      });

      expect(dashboard.activeDaysLast16Weeks).toBe(8);
      expect(dashboard.totalActionsLast16Weeks).toBe(24);
      expect(dashboard.dailyStreak).toBe(3);
      expect(dashboard.longestActiveStreak).toBe(5);
    });

    it('evaluates all 12 cultural badge unlock thresholds and contains zero blank U+07B1', () => {
      const pools = makePools();
      const baseKnown = [
        // 10 maritime (Nakhudhaa)
        ...pools.categoryPools!.maritime.slice(0, 10),
        // 10 marine (Reef Angler)
        ...pools.categoryPools!.marine.slice(0, 10),
        // 10 flora (Botanical Keeper)
        ...pools.categoryPools!.flora.slice(0, 10),
        // 3 each from 3 more topics -> 6 topics with >=3 (Polymath)
        ...pools.categoryPools!.food.slice(0, 3),
        ...pools.categoryPools!.weather.slice(0, 3),
        ...pools.categoryPools!.wildlife.slice(0, 3),
        // 10 honorific (Maaiy Bas Scholar)
        ...pools.deckPools.honorific.slice(0, 10),
        // 5 proverbs (Proverb Sage)
        ...pools.deckPools.proverb.slice(0, 5),
        // 10 dialect (Dialect Explorer)
        ...pools.deckPools.dialect.slice(0, 10),
      ];
      // Total unique known >= 64 -> also unlocks Radheef Navigator (50)

      const dashboard = computeProgressDashboard({
        todayKey: '2026-12-28',
        knownIds: baseKnown,
        srsCards: [],
        customDeckCount: 1,
        dailyProgress: {
          dateKey: '2026-12-28',
          assignedIds: [],
          completedIds: [],
          swappedIds: [],
          streakCount: 7,
          lastStreakDate: '2026-12-28',
        },
        gamePools: pools,
        wordleStats: { played: 1, won: 1, currentStreak: 1, maxStreak: 1, lastPlayedDate: '2026-12-28' },
        clueStats: { played: 1, won: 1, currentStreak: 1, maxStreak: 1, lastPlayedDate: '2026-12-28' },
        topicQuizStats: { played: 1, bestSprint10: 8, bestBlitz60: 0, bestStreak: 4, totalCorrect: 8, totalAnswered: 10 },
        pathfinderStats: { played: 1, won: 1, currentStreak: 1, maxStreak: 1, lastPlayedDate: '2026-12-28' },
        spellingBeeStats: { played: 1, bestScore: 30, totalWordsFound: 5, pangramsFound: 1, currentStreak: 1, maxStreak: 1, lastPlayedDate: '2026-12-28' },
      });

      expect(dashboard.badges).toHaveLength(12);
      expect(dashboard.unlockedBadgeCount).toBe(12);
      for (const badge of dashboard.badges) {
        expect(badge.unlocked).toBe(true);
        // Never use blank U+07B1 in Dhivehi Faruma UI text
        expect(badge.titleDv).not.toContain('\u07B1');
        expect(badge.descriptionDv).not.toContain('\u07B1');
      }

      // Verify Honeycomb Weaver stays locked below 15 words with 0 pangrams
      const lockedBee = computeProgressDashboard({
        todayKey: '2026-12-28',
        knownIds: [],
        srsCards: [],
        spellingBeeStats: {
          played: 2,
          bestScore: 20,
          totalWordsFound: 14,
          pangramsFound: 0,
          currentStreak: 1,
          maxStreak: 1,
          lastPlayedDate: '2026-12-28',
        },
      });
      const honeycomb = lockedBee.badges.find((b) => b.id === 'honeycomb_weaver')!;
      expect(honeycomb.unlocked).toBe(false);
      expect(honeycomb.progress).toBe(14);
      expect(honeycomb.target).toBe(15);
    });
  });

  describe('progressCardCanvas helpers', () => {
    it('exports standard 4:5 dimensions and builds safe filenames', () => {
      expect(PROGRESS_CARD_WIDTH).toBe(1080);
      expect(PROGRESS_CARD_HEIGHT).toBe(1350);
      expect(buildProgressCardFilename('2026-12-28')).toBe(
        'koshaaru-progress-2026-12-28.png'
      );
      expect(buildProgressCardFilename('')).toBe('koshaaru-progress-summary.png');
    });
  });
});
