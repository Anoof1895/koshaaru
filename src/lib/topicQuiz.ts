import type { CategoryTag, DictionaryEntry, GamePools } from '../types/dictionary.ts';
import { mulberry32 } from './date.ts';
import { CATEGORY_KEYS } from './labels.ts';

export type QuizTopic = CategoryTag | 'all';
export type QuizMode = 'sprint10' | 'blitz60';
export type QuizDirection = 'dv-en' | 'en-dv' | 'mixed';

export interface QuizQuestion {
  id: string;
  entry: DictionaryEntry;
  direction: 'dv-en' | 'en-dv';
  options: DictionaryEntry[];
  correctIndex: number;
  topic: CategoryTag;
}

export interface TopicQuizStats {
  played: number;
  bestSprint10: number;
  bestBlitz60: number;
  bestStreak: number;
  totalCorrect: number;
  totalAnswered: number;
  byTopic?: Partial<Record<QuizTopic, { bestScore: number; played: number }>>;
}

export const DEFAULT_TOPIC_QUIZ_STATS: TopicQuizStats = {
  played: 0,
  bestSprint10: 0,
  bestBlitz60: 0,
  bestStreak: 0,
  totalCorrect: 0,
  totalAnswered: 0,
  byTopic: {},
};

export function normalizeQuizGloss(enGloss?: string): string {
  return (enGloss ?? '').trim().toLowerCase();
}

export function isEligibleQuizEntry(entry: DictionaryEntry): boolean {
  if (!entry) return false;
  const headword = (entry.headword ?? '').trim();
  if (!headword || /\s/.test(headword)) return false;
  if (typeof entry.graphemeCount !== 'number' || entry.graphemeCount < 2) {
    return false;
  }
  const gloss = (entry.enGloss ?? '').trim();
  if (gloss.length < 2 || gloss.length > 55) return false;
  if (!Array.isArray(entry.senses) || entry.senses.length === 0) return false;
  return true;
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function buildQuizQuestions(
  candidates: DictionaryEntry[],
  topic: QuizTopic,
  direction: QuizDirection,
  count: number,
  seed?: number
): QuizQuestion[] {
  if (count <= 0 || !Array.isArray(candidates) || candidates.length === 0) {
    return [];
  }

  const effectiveSeed = seed !== undefined ? seed : Date.now();
  const rng = mulberry32(effectiveSeed >>> 0);

  // Deduplicate by entry.id and filter for quiz eligibility
  const seenIds = new Set<number>();
  const eligible: DictionaryEntry[] = [];
  for (const entry of candidates) {
    if (!entry || seenIds.has(entry.id)) continue;
    if (isEligibleQuizEntry(entry)) {
      seenIds.add(entry.id);
      eligible.push(entry);
    }
  }

  if (eligible.length < 4) return [];

  const targetPool =
    topic === 'all'
      ? eligible
      : eligible.filter(
          (entry) => Array.isArray(entry.categories) && entry.categories.includes(topic)
        );

  if (targetPool.length === 0) return [];

  // Index eligible entries by category for fast same-category distractor lookup
  const byCategory = new Map<CategoryTag, DictionaryEntry[]>();
  for (const entry of eligible) {
    if (!Array.isArray(entry.categories)) continue;
    for (const cat of entry.categories) {
      let bucket = byCategory.get(cat);
      if (!bucket) {
        bucket = [];
        byCategory.set(cat, bucket);
      }
      bucket.push(entry);
    }
  }

  const shuffledTargets = shuffleWithRng(targetPool, rng);

  // Prepare balanced randomized directions for 'mixed' mode
  const mixedDirections: Array<'dv-en' | 'en-dv'> = [];
  if (direction === 'mixed') {
    const startWithDvEn = rng() < 0.5;
    for (let i = 0; i < count; i++) {
      const useDvEn = i % 2 === 0 ? startWithDvEn : !startWithDvEn;
      mixedDirections.push(useDvEn ? 'dv-en' : 'en-dv');
    }
  }
  const shuffledMixedDirs =
    direction === 'mixed' ? shuffleWithRng(mixedDirections, rng) : [];

  const questions: QuizQuestion[] = [];

  for (const target of shuffledTargets) {
    if (questions.length >= count) break;

    const usedIds = new Set<number>([target.id]);
    const usedGlosses = new Set<string>([normalizeQuizGloss(target.enGloss)]);
    const distractors: DictionaryEntry[] = [];

    const preferredCats: CategoryTag[] =
      topic !== 'all'
        ? [topic]
        : Array.isArray(target.categories)
        ? target.categories
        : [];

    // 1. Prefer same-category distractors
    if (preferredCats.length > 0) {
      const sameCatMap = new Map<number, DictionaryEntry>();
      for (const cat of preferredCats) {
        const list = byCategory.get(cat);
        if (!list) continue;
        for (const cand of list) {
          if (!usedIds.has(cand.id) && !sameCatMap.has(cand.id)) {
            sameCatMap.set(cand.id, cand);
          }
        }
      }
      const sameCatShuffled = shuffleWithRng(Array.from(sameCatMap.values()), rng);
      for (const cand of sameCatShuffled) {
        if (distractors.length >= 3) break;
        const normGloss = normalizeQuizGloss(cand.enGloss);
        if (usedIds.has(cand.id) || usedGlosses.has(normGloss)) continue;
        usedIds.add(cand.id);
        usedGlosses.add(normGloss);
        distractors.push(cand);
      }
    }

    // 2. Fallback to any other eligible candidates if needed
    if (distractors.length < 3) {
      const fallbackShuffled = shuffleWithRng(eligible, rng);
      for (const cand of fallbackShuffled) {
        if (distractors.length >= 3) break;
        const normGloss = normalizeQuizGloss(cand.enGloss);
        if (usedIds.has(cand.id) || usedGlosses.has(normGloss)) continue;
        usedIds.add(cand.id);
        usedGlosses.add(normGloss);
        distractors.push(cand);
      }
    }

    if (distractors.length < 3) continue;

    const options = shuffleWithRng([target, ...distractors], rng);
    const correctIndex = options.findIndex((opt) => opt.id === target.id);
    if (correctIndex < 0) continue;

    const qDirection: 'dv-en' | 'en-dv' =
      direction === 'mixed'
        ? shuffledMixedDirs[questions.length] ?? (rng() < 0.5 ? 'dv-en' : 'en-dv')
        : direction;

    const questionTopic: CategoryTag =
      topic !== 'all'
        ? topic
        : target.categories?.[0] ?? CATEGORY_KEYS[0];

    questions.push({
      id: `${effectiveSeed >>> 0}-${questions.length}-${target.id}-${qDirection}`,
      entry: target,
      direction: qDirection,
      options,
      correctIndex,
      topic: questionTopic,
    });
  }

  return questions;
}

export function buildTopicQuizShareText(
  topicLabel: string,
  mode: QuizMode,
  score: number,
  total: number,
  maxStreak: number
): string {
  const safeTotal = Math.max(0, total);
  const safeScore = Math.max(0, Math.min(score, safeTotal || score));
  const pct = safeTotal > 0 ? Math.round((safeScore / safeTotal) * 100) : 0;
  const modeLabel = mode === 'sprint10' ? '10-Question Sprint' : '60s Blitz';

  const blockCount = mode === 'sprint10' && safeTotal > 0 && safeTotal <= 10 ? safeTotal : 10;
  const filledCount =
    safeTotal > 0 ? Math.round((safeScore / safeTotal) * blockCount) : 0;
  const bar = Array.from({ length: blockCount }, (_, i) =>
    i < filledCount ? '🟩' : '⬜'
  ).join('');

  return [
    `ކޮށާރު · Koshaaru Topic Quiz (${topicLabel})`,
    `${modeLabel} · ${safeScore}/${safeTotal} (${pct}%) · Streak ${maxStreak}`,
    bar,
  ].join('\n');
}

export function sampleCandidateIdsForTopic(
  gamePools: GamePools,
  topic: QuizTopic,
  targetCount: number = 120,
  seed?: number
): number[] {
  const rng = mulberry32((seed !== undefined ? seed : Date.now()) >>> 0);
  const catPools = gamePools.categoryPools;
  const chosen = new Set<number>();

  if (topic === 'all') {
    if (catPools) {
      const perCat = Math.max(8, Math.ceil(targetCount / CATEGORY_KEYS.length));
      for (const cat of CATEGORY_KEYS) {
        const ids = catPools[cat] ?? [];
        const picked = shuffleWithRng(ids, rng).slice(0, perCat);
        for (const id of picked) chosen.add(id);
      }
    }
    if (chosen.size < targetCount) {
      const fallback = shuffleWithRng(
        [...gamePools.dailyCuratedIds, ...gamePools.clueChallengeIds],
        rng
      );
      for (const id of fallback) {
        if (chosen.size >= targetCount) break;
        chosen.add(id);
      }
    }
    return shuffleWithRng(Array.from(chosen), rng).slice(0, targetCount);
  }

  const primaryIds = catPools?.[topic] ?? [];
  const primaryPicked = shuffleWithRng(primaryIds, rng).slice(0, targetCount);
  for (const id of primaryPicked) chosen.add(id);

  // Add a small fallback buffer from other categories if the chosen topic pool is small
  if (primaryPicked.length < 40 && catPools) {
    const otherIds: number[] = [];
    for (const cat of CATEGORY_KEYS) {
      if (cat === topic) continue;
      const list = catPools[cat] ?? [];
      for (const id of list.slice(0, 15)) {
        if (!chosen.has(id)) otherIds.push(id);
      }
    }
    for (const id of shuffleWithRng(otherIds, rng).slice(0, 24)) {
      chosen.add(id);
    }
  }

  return Array.from(chosen);
}

export function recordTopicQuizStats(
  prev: TopicQuizStats,
  topic: QuizTopic,
  mode: QuizMode,
  score: number,
  answeredCount: number,
  maxStreak: number
): TopicQuizStats {
  const prevByTopic = prev.byTopic ?? {};
  const prevTopicEntry = prevByTopic[topic] ?? { bestScore: 0, played: 0 };

  return {
    played: prev.played + 1,
    bestSprint10:
      mode === 'sprint10' ? Math.max(prev.bestSprint10, score) : prev.bestSprint10,
    bestBlitz60:
      mode === 'blitz60' ? Math.max(prev.bestBlitz60, score) : prev.bestBlitz60,
    bestStreak: Math.max(prev.bestStreak, maxStreak),
    totalCorrect: prev.totalCorrect + score,
    totalAnswered: prev.totalAnswered + answeredCount,
    byTopic: {
      ...prevByTopic,
      [topic]: {
        bestScore: Math.max(prevTopicEntry.bestScore, score),
        played: prevTopicEntry.played + 1,
      },
    },
  };
}
