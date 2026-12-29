import type { DictionaryEntry, UiLanguage } from '../types/dictionary.ts';
import {
  THAANA_BASE_CONSONANTS,
  THAANA_FILI,
  THAANA_PRIMARY_CONSONANTS,
  compareThaanaHeadwords,
} from './thaana.ts';
import { fnv1aHash, mulberry32 } from './date.ts';

export type SpellingBeeRankKey =
  | 'novice'
  | 'skilled'
  | 'scholar'
  | 'genius'
  | 'queen_bee';

export interface SpellingBeeRankDefinition {
  key: SpellingBeeRankKey;
  labelEn: string;
  labelDv: string;
  thresholdPct: number;
}

export const SPELLING_BEE_RANKS: readonly SpellingBeeRankDefinition[] = [
  { key: 'novice', labelEn: 'Novice', labelDv: 'ފަށައިގަންނަ', thresholdPct: 0 },
  { key: 'skilled', labelEn: 'Skilled', labelDv: 'ހުނަރުވެރި', thresholdPct: 15 },
  { key: 'scholar', labelEn: 'Scholar', labelDv: 'ޢިލްމުވެރި', thresholdPct: 35 },
  { key: 'genius', labelEn: 'Genius', labelDv: 'ވިސްނުންތޫނު', thresholdPct: 65 },
  { key: 'queen_bee', labelEn: 'Queen Bee', labelDv: 'ކޮށާރު ރާނީ', thresholdPct: 100 },
] as const;

export interface SpellingBeeRankInfo {
  key: SpellingBeeRankKey;
  labelEn: string;
  labelDv: string;
  thresholdPct: number;
  minScore: number;
  nextRankKey: SpellingBeeRankKey | null;
  nextRankLabelEn: string | null;
  nextRankLabelDv: string | null;
  pointsToNext: number;
  progressPct: number;
}

export interface SpellingBeeWord {
  id: number;
  headword: string;
  romanized: string;
  enGloss?: string;
  baseSignature: string;
  uniqueBases: string[];
  points: number;
  isPangram: boolean;
}

export interface SpellingBeeHive {
  hiveKey: string;
  dateKey: string;
  isPractice: boolean;
  centerLetter: string;
  outerLetters: string[];
  words: SpellingBeeWord[];
  pangramIds: number[];
  maxScore: number;
}

export interface SpellingBeeGameRecord {
  dateKey: string;
  hiveKey: string;
  centerLetter: string;
  outerLetters: string[];
  foundIds: number[];
  score: number;
}

export interface SpellingBeeStats {
  played: number;
  bestScore: number;
  totalWordsFound: number;
  pangramsFound: number;
  currentStreak: number;
  maxStreak: number;
  lastPlayedDate: string | null;
}

export const DEFAULT_SPELLING_BEE_STATS: SpellingBeeStats = {
  played: 0,
  bestScore: 0,
  totalWordsFound: 0,
  pangramsFound: 0,
  currentStreak: 0,
  maxStreak: 0,
  lastPlayedDate: null,
};

export const SPELLING_BEE_META_KEYS = {
  stats: 'spelling_bee_stats',
  dailyPrefix: 'spelling_bee_daily_',
  dailyForDate: (dateKey: string): string => `spelling_bee_daily_${dateKey}`,
} as const;

export type SpellingBeeGuessErrorReason =
  | 'too_short'
  | 'missing_center'
  | 'invalid_letter'
  | 'already_found'
  | 'not_in_list';

export type SpellingBeeGuessResult =
  | {
      ok: true;
      word: SpellingBeeWord;
      points: number;
      isPangram: boolean;
    }
  | {
      ok: false;
      reason: SpellingBeeGuessErrorReason;
      word?: SpellingBeeWord;
    };

export interface GenerateSpellingBeeOptions {
  practice?: boolean;
  seed?: number;
  minWords?: number;
  maxWords?: number;
}

const FILI_SET = new Set<string>(THAANA_FILI);
const BASE_CONSONANT_SET = new Set<string>(THAANA_BASE_CONSONANTS);

// Contiguous Unicode BMP ranges for fast charCodeAt scanning:
// Primary consonants: U+0780 (ހ) .. U+0797 (ޗ) -> 24 consonants (excludes dotted & U+07B1)
// Fili marks: U+07A6 (ަ) .. U+07B0 (ް) -> 11 marks
const PRIMARY_START = 0x0780;
const PRIMARY_END = 0x0797;
const FILI_START = 0x07a6;
const FILI_END = 0x07b0;

/**
 * Strips all Thaana fili (vowel/sukun marks) and returns ordered base consonants.
 */
export function extractBaseConsonants(word: string): string[] {
  const out: string[] = [];
  if (!word) return out;
  for (const ch of word) {
    if (FILI_SET.has(ch)) continue;
    if (BASE_CONSONANT_SET.has(ch)) {
      out.push(ch);
    }
  }
  return out;
}

/**
 * Spelling Bee scoring:
 * - 3 base consonants = 1 pt
 * - 4+ base consonants = baseCount pts
 * - Pangram (uses all 7 unique hive consonants) = +7 bonus pts
 */
export function scoreSpellingBeeWord(baseCount: number, isPangram: boolean): number {
  if (baseCount < 3) return 0;
  const basePoints = baseCount === 3 ? 1 : baseCount;
  return isPangram ? basePoints + 7 : basePoints;
}

function rankMinScore(maxScore: number, thresholdPct: number): number {
  if (maxScore <= 0 || thresholdPct <= 0) return 0;
  if (thresholdPct >= 100) return maxScore;
  return Math.min(maxScore, Math.ceil((maxScore * thresholdPct) / 100));
}

export function getSpellingBeeRank(
  score: number,
  maxScore: number
): SpellingBeeRankInfo {
  const safeMax = Math.max(0, maxScore);
  const safeScore = Math.max(0, score);

  if (safeMax === 0) {
    const first = SPELLING_BEE_RANKS[0];
    return {
      key: first.key,
      labelEn: first.labelEn,
      labelDv: first.labelDv,
      thresholdPct: first.thresholdPct,
      minScore: 0,
      nextRankKey: null,
      nextRankLabelEn: null,
      nextRankLabelDv: null,
      pointsToNext: 0,
      progressPct: 0,
    };
  }

  let activeIdx = 0;
  for (let i = SPELLING_BEE_RANKS.length - 1; i >= 1; i--) {
    const thresholdScore = rankMinScore(safeMax, SPELLING_BEE_RANKS[i].thresholdPct);
    if (safeScore >= thresholdScore && safeScore > 0) {
      activeIdx = i;
      break;
    }
  }

  const current = SPELLING_BEE_RANKS[activeIdx];
  const next = SPELLING_BEE_RANKS[activeIdx + 1] ?? null;
  const currentMin = rankMinScore(safeMax, current.thresholdPct);
  const nextMin = next ? rankMinScore(safeMax, next.thresholdPct) : safeMax;
  const progressPct = Math.min(100, Math.round((safeScore / safeMax) * 100));

  return {
    key: current.key,
    labelEn: current.labelEn,
    labelDv: current.labelDv,
    thresholdPct: current.thresholdPct,
    minScore: currentMin,
    nextRankKey: next ? next.key : null,
    nextRankLabelEn: next ? next.labelEn : null,
    nextRankLabelDv: next ? next.labelDv : null,
    pointsToNext: next ? Math.max(0, nextMin - safeScore) : 0,
    progressPct,
  };
}

interface CandidateWord {
  entry: DictionaryEntry;
  headword: string;
  baseSignature: string;
  baseCount: number;
  mask: number;
  uniqueCount: number;
}

interface PreparedSpellingBeeCorpus {
  candidates: CandidateWord[];
  masks: Int32Array;
  sortedPangramMasks: number[];
}

const preparedCorpusCache = new WeakMap<
  DictionaryEntry[],
  PreparedSpellingBeeCorpus
>();

function prepareCorpus(entries: DictionaryEntry[]): PreparedSpellingBeeCorpus {
  const cached = preparedCorpusCache.get(entries);
  if (cached) return cached;

  const bySignature = new Map<string, CandidateWord>();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry || !entry.headword) continue;
    const headword = entry.headword.trim();
    const len = headword.length;
    if (len === 0) continue;

    let valid = true;
    let mask = 0;
    let baseCount = 0;
    let baseSignature = '';

    for (let k = 0; k < len; k++) {
      const code = headword.charCodeAt(k);
      if (code >= FILI_START && code <= FILI_END) continue;
      if (code >= PRIMARY_START && code <= PRIMARY_END) {
        const bitIdx = code - PRIMARY_START;
        mask |= 1 << bitIdx;
        baseCount++;
        baseSignature += THAANA_PRIMARY_CONSONANTS[bitIdx];
      } else {
        // Reject spaces, punctuation, extended dotted letters, and U+07B1
        valid = false;
        break;
      }
    }

    if (!valid || baseCount < 3) continue;

    // Count unique consonants (Hamming weight of 24-bit mask)
    let tmp = mask;
    let uniqueCount = 0;
    while (tmp !== 0) {
      tmp &= tmp - 1;
      uniqueCount++;
    }
    if (uniqueCount > 7) continue;

    const existing = bySignature.get(baseSignature);
    if (!existing || isBetterCandidate(entry, existing.entry)) {
      bySignature.set(baseSignature, {
        entry,
        headword,
        baseSignature,
        baseCount,
        mask,
        uniqueCount,
      });
    }
  }

  const candidates = Array.from(bySignature.values());
  const pangramMaskSet = new Set<number>();
  const masks = new Int32Array(candidates.length);
  for (let i = 0; i < candidates.length; i++) {
    const m = candidates[i].mask;
    masks[i] = m;
    if (candidates[i].uniqueCount === 7) {
      pangramMaskSet.add(m);
    }
  }

  const sortedPangramMasks = Array.from(pangramMaskSet).sort((a, b) => a - b);
  const prepared: PreparedSpellingBeeCorpus = {
    candidates,
    masks,
    sortedPangramMasks,
  };
  preparedCorpusCache.set(entries, prepared);
  return prepared;
}

function isBetterCandidate(next: DictionaryEntry, current: DictionaryEntry): boolean {
  if (next.isCuratedDaily !== current.isCuratedDaily) {
    return next.isCuratedDaily;
  }
  const nextHasGloss = Boolean(next.enGloss && next.enGloss.trim().length > 0);
  const curHasGloss = Boolean(current.enGloss && current.enGloss.trim().length > 0);
  if (nextHasGloss !== curHasGloss) {
    return nextHasGloss;
  }
  if (next.referencedInCount !== current.referencedInCount) {
    return next.referencedInCount > current.referencedInCount;
  }
  if (next.senses.length !== current.senses.length) {
    return next.senses.length > current.senses.length;
  }
  return next.id < current.id;
}

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function extractMaskBitIndices(mask: number): number[] {
  const indices: number[] = [];
  for (let bit = 0; bit < 24; bit++) {
    if ((mask & (1 << bit)) !== 0) {
      indices.push(bit);
    }
  }
  return indices;
}

/**
 * Deterministically generates a 7-consonant Thaana Spelling Bee hive (1 center + 6 outer)
 * restricted strictly to the 24 THAANA_PRIMARY_CONSONANTS (excluding U+07B1).
 * Uses 24-bit consonant bitmasks for sub-50ms selection even across 40k+ Radheef entries.
 */
export function generateSpellingBeeHive(
  entries: DictionaryEntry[],
  dateKey: string,
  options?: GenerateSpellingBeeOptions
): SpellingBeeHive | null {
  const isPractice = Boolean(options?.practice);
  const practiceSeed = options?.seed ?? 1;
  const minWords = Math.max(1, options?.minWords ?? 20);
  const maxWords = Math.max(minWords, options?.maxWords ?? 80);

  // 1 & 2. Filter/deduplicate candidates and collect pangram masks (WeakMap-cached per entries array)
  const { candidates, masks, sortedPangramMasks } = prepareCorpus(entries);
  if (candidates.length === 0 || sortedPangramMasks.length === 0) return null;

  // 3. Seeded deterministic RNG
  const seedStr = isPractice
    ? `bas-koshaaru-practice-v1:${dateKey}:${practiceSeed}`
    : `bas-koshaaru-daily-v1:${dateKey}`;
  const rng = mulberry32(fnv1aHash(seedStr));

  const shuffledMasks = shuffleWithRng(sortedPangramMasks, rng);
  const targetMid = (minWords + maxWords) / 2;

  let chosenMask = -1;
  let chosenCenterBit = -1;

  // Track best fallback in case corpus has no hive strictly inside [minWords, maxWords]
  let fallbackMask = -1;
  let fallbackCenterBit = -1;
  let fallbackDistance = Number.POSITIVE_INFINITY;
  let fallbackCount = 0;

  const maxToInspect = Math.min(shuffledMasks.length, 600);
  const slotOrderTemplate = [0, 1, 2, 3, 4, 5, 6];

  for (let mIdx = 0; mIdx < maxToInspect; mIdx++) {
    const hiveMask = shuffledMasks[mIdx];
    const bitIndices = extractMaskBitIndices(hiveMask);
    const b0 = 1 << bitIndices[0];
    const b1 = 1 << bitIndices[1];
    const b2 = 1 << bitIndices[2];
    const b3 = 1 << bitIndices[3];
    const b4 = 1 << bitIndices[4];
    const b5 = 1 << bitIndices[5];
    const b6 = 1 << bitIndices[6];
    const invHiveMask = ~hiveMask;

    let c0 = 0;
    let c1 = 0;
    let c2 = 0;
    let c3 = 0;
    let c4 = 0;
    let c5 = 0;
    let c6 = 0;

    for (let i = 0; i < masks.length; i++) {
      const m = masks[i];
      if ((m & invHiveMask) === 0) {
        if ((m & b0) !== 0) c0++;
        if ((m & b1) !== 0) c1++;
        if ((m & b2) !== 0) c2++;
        if ((m & b3) !== 0) c3++;
        if ((m & b4) !== 0) c4++;
        if ((m & b5) !== 0) c5++;
        if ((m & b6) !== 0) c6++;
      }
    }

    const counts = [c0, c1, c2, c3, c4, c5, c6];
    const slotOrder = shuffleWithRng(slotOrderTemplate, rng);

    for (let s = 0; s < 7; s++) {
      const slot = slotOrder[s];
      const count = counts[slot];
      if (count >= minWords && count <= maxWords) {
        chosenMask = hiveMask;
        chosenCenterBit = bitIndices[slot];
        break;
      }

      const dist =
        count < minWords
          ? minWords - count
          : count > maxWords
          ? count - maxWords
          : 0;
      const midDist = Math.abs(count - targetMid);
      const prevMidDist = Math.abs(fallbackCount - targetMid);

      if (
        count > 0 &&
        (dist < fallbackDistance ||
          (dist === fallbackDistance && midDist < prevMidDist))
      ) {
        fallbackDistance = dist;
        fallbackCount = count;
        fallbackMask = hiveMask;
        fallbackCenterBit = bitIndices[slot];
      }
    }

    if (chosenMask !== -1) break;
  }

  if (chosenMask === -1) {
    if (fallbackMask === -1 || fallbackCenterBit === -1) return null;
    chosenMask = fallbackMask;
    chosenCenterBit = fallbackCenterBit;
  }

  const centerLetter = THAANA_PRIMARY_CONSONANTS[chosenCenterBit];
  const centerBitFlag = 1 << chosenCenterBit;
  const invChosenMask = ~chosenMask;

  const rawOuterLetters = extractMaskBitIndices(chosenMask)
    .filter((bit) => bit !== chosenCenterBit)
    .map((bit) => THAANA_PRIMARY_CONSONANTS[bit]);
  const outerLetters = shuffleWithRng(rawOuterLetters, rng);

  const words: SpellingBeeWord[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    if ((cand.mask & centerBitFlag) === 0) continue;
    if ((cand.mask & invChosenMask) !== 0) continue;

    const isPangram = cand.mask === chosenMask;
    const points = scoreSpellingBeeWord(cand.baseCount, isPangram);
    const uniqueBases = extractMaskBitIndices(cand.mask).map(
      (bit) => THAANA_PRIMARY_CONSONANTS[bit]
    );

    words.push({
      id: cand.entry.id,
      headword: cand.headword,
      romanized: cand.entry.romanized,
      enGloss: cand.entry.enGloss,
      baseSignature: cand.baseSignature,
      uniqueBases,
      points,
      isPangram,
    });
  }

  words.sort((a, b) => {
    if (a.isPangram !== b.isPangram) return a.isPangram ? -1 : 1;
    if (a.points !== b.points) return b.points - a.points;
    const cmp = compareThaanaHeadwords(a.headword, b.headword);
    if (cmp !== 0) return cmp;
    return a.id - b.id;
  });

  const pangramIds = words.filter((w) => w.isPangram).map((w) => w.id);
  const maxScore = words.reduce((sum, w) => sum + w.points, 0);
  const sortedOuterSig = [...outerLetters].sort().join('');
  const hiveKey = isPractice
    ? `practice:${dateKey}:${practiceSeed}:${centerLetter}:${sortedOuterSig}`
    : `daily:${dateKey}:${centerLetter}:${sortedOuterSig}`;

  return {
    hiveKey,
    dateKey,
    isPractice,
    centerLetter,
    outerLetters,
    words,
    pangramIds,
    maxScore,
  };
}

/**
 * Evaluates a user's Spelling Bee guess (with or without fili) against the hive.
 */
export function matchSpellingBeeGuess(
  hive: SpellingBeeHive,
  rawInput: string,
  alreadyFoundIds: Set<number>
): SpellingBeeGuessResult {
  const trimmed = rawInput.trim();
  const bases = extractBaseConsonants(trimmed);

  // Check if any non-whitespace, non-fili character wasn't a valid Thaana base consonant
  const allowedLetters = new Set<string>([hive.centerLetter, ...hive.outerLetters]);
  for (const ch of trimmed) {
    if (/\s/.test(ch) || FILI_SET.has(ch)) continue;
    if (!BASE_CONSONANT_SET.has(ch)) {
      return { ok: false, reason: 'invalid_letter' };
    }
  }

  if (bases.length < 3) {
    return { ok: false, reason: 'too_short' };
  }

  for (const base of bases) {
    if (!allowedLetters.has(base)) {
      return { ok: false, reason: 'invalid_letter' };
    }
  }

  if (!bases.includes(hive.centerLetter)) {
    return { ok: false, reason: 'missing_center' };
  }

  const signature = bases.join('');
  const match = hive.words.find((w) => w.baseSignature === signature);
  if (!match) {
    return { ok: false, reason: 'not_in_list' };
  }

  if (alreadyFoundIds.has(match.id)) {
    return { ok: false, reason: 'already_found', word: match };
  }

  return {
    ok: true,
    word: match,
    points: match.points,
    isPangram: match.isPangram,
  };
}

/**
 * Builds a compact bilingual shareable summary string for Bas-Koshaaru.
 */
export function buildSpellingBeeShareText(
  hive: SpellingBeeHive,
  foundIds: number[],
  score: number,
  lang: UiLanguage
): string {
  const rank = getSpellingBeeRank(score, hive.maxScore);
  const foundSet = new Set(foundIds);
  const foundCount = hive.words.filter((w) => foundSet.has(w.id)).length;
  const foundPangramCount = hive.pangramIds.filter((id) => foundSet.has(id)).length;
  const totalWords = hive.words.length;
  const totalPangrams = hive.pangramIds.length;

  const rankIndex = SPELLING_BEE_RANKS.findIndex((r) => r.key === rank.key);
  const progressIcons = SPELLING_BEE_RANKS.map((r, idx) => {
    if (r.key === 'queen_bee' && rank.key === 'queen_bee') return '👑';
    return idx <= rankIndex ? '🟨' : '⬜';
  }).join('');

  const hiveLine = `[${hive.centerLetter}] ${hive.outerLetters.join(' ')}`;

  if (lang === 'dv') {
    const header = hive.isPractice
      ? `ބަސް-ކޮށާރު (ތަމްރީނު) 🐝`
      : `ބަސް-ކޮށާރު ${hive.dateKey} 🐝`;
    return [
      header,
      `ދަރަޖަ: ${rank.labelDv} · ${score} / ${hive.maxScore} ޕޮއިންޓް`,
      `ލަފުޒު: ${foundCount} / ${totalWords} · ޕެންގްރާމް: ${foundPangramCount} / ${totalPangrams}`,
      progressIcons,
      hiveLine,
    ].join('\n');
  }

  const header = hive.isPractice
    ? `Bas-Koshaaru (Practice) 🐝`
    : `Bas-Koshaaru ${hive.dateKey} 🐝`;
  return [
    header,
    `Rank: ${rank.labelEn} · ${score} / ${hive.maxScore} pts`,
    `Words: ${foundCount} / ${totalWords} · Pangrams: ${foundPangramCount} / ${totalPangrams}`,
    progressIcons,
    hiveLine,
  ].join('\n');
}
