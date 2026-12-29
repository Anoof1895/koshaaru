import type { CategoryTag, GamePools } from '../types/dictionary.ts';
import type { StoredSrsCard } from './fsrs.ts';
import type { DailyProgressState } from './dailyQueue.ts';
import type { GameStats } from '../storage/db.ts';
import type { TopicQuizStats } from './topicQuiz.ts';
import { getMaleDateKey } from './date.ts';
import { CATEGORY_KEYS } from './labels.ts';

export type ActivityLogMap = Record<string, number>;

export interface ActivityHeatmapCell {
  dateKey: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  dayOfWeek: number;
  weekIndex: number;
}

export interface TopicMasteryItem {
  category: CategoryTag;
  totalInTopic: number;
  masteredCount: number;
  knownCount: number;
  srsCount: number;
  pct: number;
}

export interface SpellingBeeStatsLike {
  played: number;
  bestScore: number;
  totalWordsFound: number;
  pangramsFound: number;
  currentStreak: number;
  maxStreak: number;
  lastPlayedDate: string | null;
}

export interface UnifiedGameSummary {
  totalGamesPlayed: number;
  totalWins: number;
  distinctGamesPlayed: number;
  bestStreakAcrossGames: number;
  wordle: {
    played: number;
    won: number;
    winRatePct: number;
    currentStreak: number;
    maxStreak: number;
  };
  clue: {
    played: number;
    won: number;
    winRatePct: number;
    currentStreak: number;
    maxStreak: number;
  };
  quiz: {
    played: number;
    bestSprint10: number;
    bestBlitz60: number;
    bestStreak: number;
    accuracyPct: number;
    totalCorrect: number;
    totalAnswered: number;
  };
  pathfinder: {
    played: number;
    won: number;
    winRatePct: number;
    currentStreak: number;
    maxStreak: number;
  };
  spellingBee: {
    played: number;
    bestScore: number;
    totalWordsFound: number;
    pangramsFound: number;
    currentStreak: number;
    maxStreak: number;
  };
}

export interface CulturalBadge {
  id: string;
  icon:
    | 'compass'
    | 'crown'
    | 'book'
    | 'flame'
    | 'fish'
    | 'sparkles'
    | 'trophy'
    | 'hexagon'
    | 'layers'
    | 'star'
    | 'anchor'
    | 'award';
  titleEn: string;
  titleDv: string;
  descriptionEn: string;
  descriptionDv: string;
  unlocked: boolean;
  progress: number;
  target: number;
}

export interface ProgressDashboardData {
  todayKey: string;
  totalKnown: number;
  totalInSrs: number;
  totalMastered: number;
  totalBookmarked: number;
  customDeckCount: number;
  dailyStreak: number;
  longestActiveStreak: number;
  activeDaysLast16Weeks: number;
  totalActionsLast16Weeks: number;
  heatmap: ActivityHeatmapCell[];
  topicMastery: TopicMasteryItem[];
  games: UnifiedGameSummary;
  badges: CulturalBadge[];
  unlockedBadgeCount: number;
}

export interface ProgressStatsInput {
  todayKey?: string;
  knownIds: number[];
  srsCards: StoredSrsCard[];
  bookmarkCount?: number;
  customDeckCount?: number;
  dailyProgress?: DailyProgressState | null;
  gamePools?: GamePools | null;
  activityLog?: ActivityLogMap | null;
  wordleStats?: GameStats | null;
  clueStats?: GameStats | null;
  topicQuizStats?: TopicQuizStats | null;
  pathfinderStats?: GameStats | null;
  spellingBeeStats?: SpellingBeeStatsLike | null;
  heatmapWeeks?: number;
}

const MS_PER_DAY = 86_400_000;
const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDateKeyToUtcMs(dateKey: string): number | null {
  const match = DATE_KEY_RE.exec(dateKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function utcMsToDateKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function sanitizeCount(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return Math.floor(raw);
}

function computeIntensityLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 10) return 3;
  return 4;
}

export function incrementActivityLog(
  log: ActivityLogMap,
  dateKey: string,
  delta: number = 1
): ActivityLogMap {
  const next: ActivityLogMap = { ...log };
  const safeDelta = sanitizeCount(delta);
  if (safeDelta <= 0 || parseDateKeyToUtcMs(dateKey) === null) {
    return next;
  }
  const current = sanitizeCount(next[dateKey]);
  next[dateKey] = current + safeDelta;
  return next;
}

export function buildActivityHeatmap(
  log: ActivityLogMap,
  todayKey: string,
  weeks: number = 16
): ActivityHeatmapCell[] {
  const safeWeeks = Math.max(1, Math.floor(Number.isFinite(weeks) ? weeks : 16));
  const totalDays = safeWeeks * 7;
  const resolvedTodayKey =
    parseDateKeyToUtcMs(todayKey) !== null ? todayKey : getMaleDateKey();
  const todayMs = parseDateKeyToUtcMs(resolvedTodayKey) ?? Date.now();
  const startMs = todayMs - (totalDays - 1) * MS_PER_DAY;

  const cells: ActivityHeatmapCell[] = new Array(totalDays);
  for (let i = 0; i < totalDays; i++) {
    const cellMs = startMs + i * MS_PER_DAY;
    const dt = new Date(cellMs);
    const dateKey = dt.toISOString().slice(0, 10);
    const count = sanitizeCount(log[dateKey]);
    cells[i] = {
      dateKey,
      count,
      level: computeIntensityLevel(count),
      dayOfWeek: dt.getUTCDay(),
      weekIndex: Math.floor(i / 7),
    };
  }
  return cells;
}

function computeStreaksFromLog(
  log: ActivityLogMap,
  todayMs: number
): { longest: number; current: number } {
  const activeDayMs: number[] = [];
  for (const [key, value] of Object.entries(log)) {
    if (sanitizeCount(value) <= 0) continue;
    const ms = parseDateKeyToUtcMs(key);
    if (ms !== null) {
      activeDayMs.push(ms);
    }
  }

  if (activeDayMs.length === 0) {
    return { longest: 0, current: 0 };
  }

  activeDayMs.sort((a, b) => a - b);

  // Deduplicate and compute longest consecutive run
  let longest = 1;
  let run = 1;
  const activeSet = new Set<number>([activeDayMs[0]]);
  for (let i = 1; i < activeDayMs.length; i++) {
    const prev = activeDayMs[i - 1];
    const curr = activeDayMs[i];
    if (curr === prev) continue;
    activeSet.add(curr);
    if (curr - prev === MS_PER_DAY) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 1;
    }
  }

  // Current streak ending today or yesterday
  let anchorMs = todayMs;
  if (!activeSet.has(anchorMs)) {
    anchorMs = todayMs - MS_PER_DAY;
  }
  let current = 0;
  while (activeSet.has(anchorMs)) {
    current += 1;
    anchorMs -= MS_PER_DAY;
  }

  return { longest, current };
}

function computeWinRatePct(won: number, played: number): number {
  if (played <= 0) return 0;
  return Math.min(100, Math.round((won / played) * 100));
}

function countIntersection(ids: readonly number[] | undefined, set: Set<number>): number {
  if (!ids || ids.length === 0 || set.size === 0) return 0;
  const seen = new Set<number>();
  let count = 0;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (seen.has(id)) continue;
    seen.add(id);
    if (set.has(id)) count += 1;
  }
  return count;
}

export function computeProgressDashboard(
  input: ProgressStatsInput
): ProgressDashboardData {
  const rawTodayKey = input.todayKey?.trim() || getMaleDateKey();
  const parsedTodayMs = parseDateKeyToUtcMs(rawTodayKey);
  const todayMs =
    parsedTodayMs ?? parseDateKeyToUtcMs(getMaleDateKey()) ?? Date.now();
  const todayKey = utcMsToDateKey(todayMs);

  const knownSet = new Set<number>();
  for (const id of input.knownIds ?? []) {
    if (typeof id === 'number' && Number.isFinite(id)) {
      knownSet.add(id);
    }
  }

  const srsIdSet = new Set<number>();
  for (const card of input.srsCards ?? []) {
    if (card && typeof card.entryId === 'number' && Number.isFinite(card.entryId)) {
      srsIdSet.add(card.entryId);
    }
  }

  const masteredSet = new Set<number>(knownSet);
  for (const id of srsIdSet) {
    masteredSet.add(id);
  }

  const totalKnown = knownSet.size;
  const totalInSrs = srsIdSet.size;
  const totalMastered = masteredSet.size;
  const totalBookmarked = sanitizeCount(input.bookmarkCount ?? 0);
  const customDeckCount = sanitizeCount(input.customDeckCount ?? 0);

  const activityLog: ActivityLogMap = input.activityLog ?? {};
  const heatmap = buildActivityHeatmap(
    activityLog,
    todayKey,
    input.heatmapWeeks ?? 16
  );

  let activeDaysLast16Weeks = 0;
  let totalActionsLast16Weeks = 0;
  for (const cell of heatmap) {
    if (cell.count > 0) {
      activeDaysLast16Weeks += 1;
      totalActionsLast16Weeks += cell.count;
    }
  }

  const { longest: logLongestStreak, current: logCurrentStreak } =
    computeStreaksFromLog(activityLog, todayMs);
  const savedDailyStreak = sanitizeCount(input.dailyProgress?.streakCount ?? 0);
  const dailyStreak = Math.max(savedDailyStreak, logCurrentStreak);
  const longestActiveStreak = Math.max(logLongestStreak, dailyStreak);

  // Per-topic mastery across all 12 CATEGORY_KEYS
  const categoryPools = input.gamePools?.categoryPools;
  const topicMastery: TopicMasteryItem[] = CATEGORY_KEYS.map((category) => {
    const rawPool = categoryPools?.[category] ?? [];
    const uniqueTopicIds = new Set<number>();
    let knownCount = 0;
    let srsCount = 0;
    let masteredCount = 0;

    for (let i = 0; i < rawPool.length; i++) {
      const id = rawPool[i];
      if (uniqueTopicIds.has(id)) continue;
      uniqueTopicIds.add(id);
      if (knownSet.has(id)) knownCount += 1;
      if (srsIdSet.has(id)) srsCount += 1;
      if (masteredSet.has(id)) masteredCount += 1;
    }

    const totalInTopic = uniqueTopicIds.size;
    const pct =
      totalInTopic > 0
        ? Math.min(100, Math.round((masteredCount / totalInTopic) * 1000) / 10)
        : 0;

    return {
      category,
      totalInTopic,
      masteredCount,
      knownCount,
      srsCount,
      pct,
    };
  });

  // Unified 5-game arcade aggregation
  const wordlePlayed = sanitizeCount(input.wordleStats?.played ?? 0);
  const wordleWon = Math.min(
    wordlePlayed,
    sanitizeCount(input.wordleStats?.won ?? 0)
  );
  const wordleCurrentStreak = sanitizeCount(
    input.wordleStats?.currentStreak ?? 0
  );
  const wordleMaxStreak = Math.max(
    wordleCurrentStreak,
    sanitizeCount(input.wordleStats?.maxStreak ?? 0)
  );

  const cluePlayed = sanitizeCount(input.clueStats?.played ?? 0);
  const clueWon = Math.min(cluePlayed, sanitizeCount(input.clueStats?.won ?? 0));
  const clueCurrentStreak = sanitizeCount(input.clueStats?.currentStreak ?? 0);
  const clueMaxStreak = Math.max(
    clueCurrentStreak,
    sanitizeCount(input.clueStats?.maxStreak ?? 0)
  );

  const quizPlayed = sanitizeCount(input.topicQuizStats?.played ?? 0);
  const quizBestSprint10 = sanitizeCount(
    input.topicQuizStats?.bestSprint10 ?? 0
  );
  const quizBestBlitz60 = sanitizeCount(input.topicQuizStats?.bestBlitz60 ?? 0);
  const quizBestStreak = sanitizeCount(input.topicQuizStats?.bestStreak ?? 0);
  const quizTotalAnswered = sanitizeCount(
    input.topicQuizStats?.totalAnswered ?? 0
  );
  const quizTotalCorrect = Math.min(
    quizTotalAnswered || Number.MAX_SAFE_INTEGER,
    sanitizeCount(input.topicQuizStats?.totalCorrect ?? 0)
  );
  const quizAccuracyPct =
    quizTotalAnswered > 0
      ? Math.min(100, Math.round((quizTotalCorrect / quizTotalAnswered) * 100))
      : 0;

  const pathfinderPlayed = sanitizeCount(input.pathfinderStats?.played ?? 0);
  const pathfinderWon = Math.min(
    pathfinderPlayed,
    sanitizeCount(input.pathfinderStats?.won ?? 0)
  );
  const pathfinderCurrentStreak = sanitizeCount(
    input.pathfinderStats?.currentStreak ?? 0
  );
  const pathfinderMaxStreak = Math.max(
    pathfinderCurrentStreak,
    sanitizeCount(input.pathfinderStats?.maxStreak ?? 0)
  );

  const beePlayed = sanitizeCount(input.spellingBeeStats?.played ?? 0);
  const beeBestScore = sanitizeCount(input.spellingBeeStats?.bestScore ?? 0);
  const beeTotalWordsFound = sanitizeCount(
    input.spellingBeeStats?.totalWordsFound ?? 0
  );
  const beePangramsFound = sanitizeCount(
    input.spellingBeeStats?.pangramsFound ?? 0
  );
  const beeCurrentStreak = sanitizeCount(
    input.spellingBeeStats?.currentStreak ?? 0
  );
  const beeMaxStreak = Math.max(
    beeCurrentStreak,
    sanitizeCount(input.spellingBeeStats?.maxStreak ?? 0)
  );

  const distinctGamesPlayed = [
    wordlePlayed,
    cluePlayed,
    quizPlayed,
    pathfinderPlayed,
    beePlayed,
  ].filter((p) => p > 0).length;

  const games: UnifiedGameSummary = {
    totalGamesPlayed:
      wordlePlayed + cluePlayed + quizPlayed + pathfinderPlayed + beePlayed,
    totalWins: wordleWon + clueWon + pathfinderWon,
    distinctGamesPlayed,
    bestStreakAcrossGames: Math.max(
      wordleMaxStreak,
      clueMaxStreak,
      quizBestStreak,
      pathfinderMaxStreak,
      beeMaxStreak
    ),
    wordle: {
      played: wordlePlayed,
      won: wordleWon,
      winRatePct: computeWinRatePct(wordleWon, wordlePlayed),
      currentStreak: wordleCurrentStreak,
      maxStreak: wordleMaxStreak,
    },
    clue: {
      played: cluePlayed,
      won: clueWon,
      winRatePct: computeWinRatePct(clueWon, cluePlayed),
      currentStreak: clueCurrentStreak,
      maxStreak: clueMaxStreak,
    },
    quiz: {
      played: quizPlayed,
      bestSprint10: quizBestSprint10,
      bestBlitz60: quizBestBlitz60,
      bestStreak: quizBestStreak,
      accuracyPct: quizAccuracyPct,
      totalCorrect: quizTotalCorrect,
      totalAnswered: quizTotalAnswered,
    },
    pathfinder: {
      played: pathfinderPlayed,
      won: pathfinderWon,
      winRatePct: computeWinRatePct(pathfinderWon, pathfinderPlayed),
      currentStreak: pathfinderCurrentStreak,
      maxStreak: pathfinderMaxStreak,
    },
    spellingBee: {
      played: beePlayed,
      bestScore: beeBestScore,
      totalWordsFound: beeTotalWordsFound,
      pangramsFound: beePangramsFound,
      currentStreak: beeCurrentStreak,
      maxStreak: beeMaxStreak,
    },
  };

  // Topic & Register mastery helpers for the 12 cultural badges
  const topicByKey = new Map<CategoryTag, TopicMasteryItem>(
    topicMastery.map((item) => [item.category, item])
  );
  const maritimeMastered = topicByKey.get('maritime')?.masteredCount ?? 0;
  const marineMastered = topicByKey.get('marine')?.masteredCount ?? 0;
  const floraMastered = topicByKey.get('flora')?.masteredCount ?? 0;
  const honorificMastered = countIntersection(
    input.gamePools?.deckPools?.honorific,
    masteredSet
  );
  const proverbMastered = countIntersection(
    input.gamePools?.deckPools?.proverb,
    masteredSet
  );
  const dialectMastered = countIntersection(
    input.gamePools?.deckPools?.dialect,
    masteredSet
  );
  const topicsWithThreeMastered = topicMastery.filter(
    (item) => item.masteredCount >= 3
  ).length;
  const bestStreak = Math.max(dailyStreak, longestActiveStreak);

  const honeycombUnlocked = beeTotalWordsFound >= 15 || beePangramsFound >= 1;
  const honeycombProgress = honeycombUnlocked
    ? Math.max(15, beeTotalWordsFound)
    : beeTotalWordsFound;

  const badges: CulturalBadge[] = [
    {
      id: 'nakhudhaa',
      icon: 'anchor',
      titleEn: 'Nakhudhaa',
      titleDv: 'ނާޚުދާ',
      descriptionEn: 'Master 10 Boats & Sea words',
      descriptionDv: 'އޮޑިދޯންޏާއި ކަނޑުގެ 10 ބަސް ދަސްކުރޭ',
      unlocked: maritimeMastered >= 10,
      progress: maritimeMastered,
      target: 10,
    },
    {
      id: 'maaiy_bas_scholar',
      icon: 'crown',
      titleEn: 'Maaiy Bas Scholar',
      titleDv: 'މާތްބަހުގެ ޢިލްމުވެރިޔާ',
      descriptionEn: 'Master 10 Honorific words',
      descriptionDv: 'މާތްބަހުގެ 10 ލަފުޒު ދަސްކުރޭ',
      unlocked: honorificMastered >= 10,
      progress: honorificMastered,
      target: 10,
    },
    {
      id: 'radheef_navigator',
      icon: 'book',
      titleEn: 'Radheef Navigator',
      titleDv: 'ރަދީފު ދަތުރުވެރިޔާ',
      descriptionEn: 'Master 50 words across the Radheef',
      descriptionDv: 'ޖުމްލަ 50 ބަސް ދަސްކުރޭ',
      unlocked: totalMastered >= 50,
      progress: totalMastered,
      target: 50,
    },
    {
      id: 'streak_7',
      icon: 'flame',
      titleEn: '7-Day Streak',
      titleDv: '7 ދުވަހުގެ ސިލްސިލާ',
      descriptionEn: 'Keep a 7-day Dhivehi study streak',
      descriptionDv: 'ވިދިވިދިގެން 7 ދުވަހު ދަސްކުރޭ',
      unlocked: bestStreak >= 7,
      progress: bestStreak,
      target: 7,
    },
    {
      id: 'reef_angler',
      icon: 'fish',
      titleEn: 'Reef Angler',
      titleDv: 'ފަރުމަސްވެރިޔާ',
      descriptionEn: 'Master 10 Fish & Marine words',
      descriptionDv: 'މަސްމަހާމެހީގެ 10 ބަސް ދަސްކުރޭ',
      unlocked: marineMastered >= 10,
      progress: marineMastered,
      target: 10,
    },
    {
      id: 'botanical_keeper',
      icon: 'sparkles',
      titleEn: 'Botanical Keeper',
      titleDv: 'ރުއްގަސް ބަލަހައްޓާ',
      descriptionEn: 'Master 10 Plants & Palms words',
      descriptionDv: 'ރުއްގަހާއި ގަހުގެ 10 ބަސް ދަސްކުރޭ',
      unlocked: floraMastered >= 10,
      progress: floraMastered,
      target: 10,
    },
    {
      id: 'proverb_sage',
      icon: 'award',
      titleEn: 'Proverb Sage',
      titleDv: 'މިސާލުބަހުގެ ޙަކީމް',
      descriptionEn: 'Master 5 Proverbs & Idioms',
      descriptionDv: '5 މިސާލުބަސް ދަސްކުރޭ',
      unlocked: proverbMastered >= 5,
      progress: proverbMastered,
      target: 5,
    },
    {
      id: 'honeycomb_weaver',
      icon: 'hexagon',
      titleEn: 'Honeycomb Weaver',
      titleDv: 'ހަތާ ވިޔާ',
      descriptionEn: 'Find 15 words or a pangram in Bas-Koshaaru',
      descriptionDv: 'ބަސް-ކޮށާރުން 15 ލަފުޒު ނުވަތަ ޕެންގްރާމެއް ހޯދާ',
      unlocked: honeycombUnlocked,
      progress: honeycombProgress,
      target: 15,
    },
    {
      id: 'arcade_all_rounder',
      icon: 'trophy',
      titleEn: 'Arcade All-Rounder',
      titleDv: 'ކުޅިވަރު މާހިރު',
      descriptionEn: 'Play all 5 Dhivehi language games',
      descriptionDv: '5 ދިވެހި ކުޅިވަރު ވެސް ކުޅޭ',
      unlocked: distinctGamesPlayed >= 5,
      progress: distinctGamesPlayed,
      target: 5,
    },
    {
      id: 'deck_curator',
      icon: 'layers',
      titleEn: 'Deck Curator',
      titleDv: 'ބަސްތައް އެކުލަވާލާ',
      descriptionEn: 'Create a custom study deck',
      descriptionDv: 'އަމިއްލަ ދަސްކުރާ ބައެއް ހަދާ',
      unlocked: customDeckCount >= 1,
      progress: customDeckCount,
      target: 1,
    },
    {
      id: 'dialect_explorer',
      icon: 'compass',
      titleEn: 'Dialect Explorer',
      titleDv: 'ބަހުރުވަ ހޯދާ',
      descriptionEn: 'Master 10 Regional Dialect words',
      descriptionDv: 'ބަހުރުވަތަކުގެ 10 ލަފުޒު ދަސްކުރޭ',
      unlocked: dialectMastered >= 10,
      progress: dialectMastered,
      target: 10,
    },
    {
      id: 'polymath',
      icon: 'star',
      titleEn: 'Atoll Polymath',
      titleDv: 'ހުރިހާ ދާއިރާއެއްގެ ޢިލްމުވެރިޔާ',
      descriptionEn: 'Master 3+ words in at least 6 topics',
      descriptionDv: 'މަދުވެގެން 6 މައުޟޫޢަކުން 3 ބަސް ދަސްކުރޭ',
      unlocked: topicsWithThreeMastered >= 6,
      progress: topicsWithThreeMastered,
      target: 6,
    },
  ];

  const unlockedBadgeCount = badges.filter((b) => b.unlocked).length;

  return {
    todayKey,
    totalKnown,
    totalInSrs,
    totalMastered,
    totalBookmarked,
    customDeckCount,
    dailyStreak,
    longestActiveStreak,
    activeDaysLast16Weeks,
    totalActionsLast16Weeks,
    heatmap,
    topicMastery,
    games,
    badges,
    unlockedBadgeCount,
  };
}
