import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CornerDownLeft,
  Delete,
  Flame,
  Hexagon,
  Loader2,
  RotateCcw,
  Share2,
  Shuffle,
  Sparkles,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import type { UserSettings } from '../types/dictionary.ts';
import {
  DEFAULT_SPELLING_BEE_STATS,
  SPELLING_BEE_META_KEYS,
  SPELLING_BEE_RANKS,
  buildSpellingBeeShareText,
  getSpellingBeeRank,
  matchSpellingBeeGuess,
  type SpellingBeeGameRecord,
  type SpellingBeeHive,
  type SpellingBeeStats,
  type SpellingBeeWord,
} from '../lib/spellingBee.ts';
import { THAANA_BASE_CONSONANTS, THAANA_FILI } from '../lib/thaana.ts';
import {
  THAANA_QWERTY_CONSONANTS,
  THAANA_QWERTY_FILI,
  isDirectThaanaInputChar,
} from '../lib/wordleKeyboard.ts';
import { getMaleDateKey, getPreviousDateKey } from '../lib/date.ts';
import { getUiDirection, t } from '../lib/labels.ts';
import { getMetaValue, setMetaValue } from '../storage/db.ts';
import { isNativePlatform, triggerHaptic } from '../lib/native.ts';

export interface SpellingBeeGameProps {
  settings: UserSettings;
  getSpellingBeeHive: (options: {
    dateKey: string;
    practice: boolean;
    seed?: number;
  }) => Promise<SpellingBeeHive | null>;
  onInspectId: (entryId: number) => void;
  onLogActivity?: (delta?: number) => void;
  isOverlayOpen?: boolean;
}

interface ToastMessage {
  id: number;
  kind: 'success' | 'pangram' | 'error' | 'info';
  text: string;
}

const THAANA_FILI_SET = new Set<string>(THAANA_FILI);
const THAANA_CONSONANT_SET = new Set<string>(THAANA_BASE_CONSONANTS);
const MAX_INPUT_LETTERS = 18;

// Flat-top 7-hex honeycomb centers in a 260x236 coordinate space (R=38, D=73)
const OUTER_HEX_POSITIONS: ReadonlyArray<{ leftPct: number; topPct: number }> = [
  { leftPct: 50, topPct: 19.07 }, // Top (-90 deg)
  { leftPct: 74.32, topPct: 34.53 }, // Top-Right (-30 deg)
  { leftPct: 74.32, topPct: 65.47 }, // Bottom-Right (30 deg)
  { leftPct: 50, topPct: 80.93 }, // Bottom (90 deg)
  { leftPct: 25.68, topPct: 65.47 }, // Bottom-Left (150 deg)
  { leftPct: 25.68, topPct: 34.53 }, // Top-Left (210 deg)
];

const HEX_CLIP_STYLE = {
  clipPath: 'polygon(25% 4%, 75% 4%, 98% 50%, 75% 96%, 25% 96%, 2% 50%)',
} as const;

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function HexTileButton({
  letter,
  isCenter,
  isFlashing,
  leftPct,
  topPct,
  onPress,
}: {
  letter: string;
  isCenter: boolean;
  isFlashing: boolean;
  leftPct: number;
  topPct: number;
  onPress: (ch: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onPress(letter)}
      aria-label={letter}
      style={{
        left: `${leftPct}%`,
        top: `${topPct}%`,
        width: '29.23%',
        height: '27.97%',
        ...HEX_CLIP_STYLE,
      }}
      className={`group absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer touch-manipulation select-none focus:outline-none transition-transform duration-100 active:scale-92 ${
        isFlashing ? 'scale-92' : 'scale-100'
      }`}
    >
      <svg
        viewBox="-40 -36 80 72"
        aria-hidden="true"
        className="h-full w-full drop-shadow-[0_1px_1px_rgba(0,0,0,0.06)]"
      >
        <polygon
          points="38,0 19,32.91 -19,32.91 -38,0 -19,-32.91 19,-32.91"
          strokeWidth={isCenter ? 2.2 : 2.5}
          strokeLinejoin="round"
          className={
            isCenter
              ? 'fill-[#0D6E6E] stroke-[#0A5959] transition-colors group-hover:fill-[#0A5C5C] dark:fill-[#2DD4BF] dark:stroke-[#14B8A6] dark:group-hover:fill-[#14B8A6]'
              : 'fill-[#FAF7F2] stroke-[#E4DCCE] transition-colors group-hover:fill-[#EFE7DA] group-hover:stroke-[#0D6E6E]/60 dark:fill-[#182C33] dark:stroke-[#213840] dark:group-hover:fill-[#1E3640] dark:group-hover:stroke-[#2DD4BF]/60'
          }
        />
      </svg>
      <span
        dir="rtl"
        className={`font-display-thaana pointer-events-none absolute inset-0 flex items-center justify-center text-2xl sm:text-[26px] font-bold leading-none ${
          isCenter
            ? 'text-white dark:text-[#0B161A]'
            : 'text-[#142126] dark:text-[#F1F5F9]'
        }`}
      >
        {letter}
      </span>
    </button>
  );
}

export function SpellingBeeGame({
  settings,
  getSpellingBeeHive,
  onInspectId,
  onLogActivity,
  isOverlayOpen = false,
}: SpellingBeeGameProps) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);
  const dateKey = getMaleDateKey();

  const [isPractice, setIsPractice] = useState(false);
  const [practiceNonce, setPracticeNonce] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const [hive, setHive] = useState<SpellingBeeHive | null>(null);
  const [outerLetters, setOuterLetters] = useState<string[]>([]);
  const [typedLetters, setTypedLetters] = useState<string[]>([]);
  const typedLettersRef = useRef<string[]>([]);

  const [foundIds, setFoundIds] = useState<number[]>([]);
  const [score, setScore] = useState(0);
  const [stats, setStats] = useState<SpellingBeeStats>(DEFAULT_SPELLING_BEE_STATS);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [flashingLetter, setFlashingLetter] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [sortFoundMode, setSortFoundMode] = useState<'recent' | 'points'>('recent');

  const loadSeqRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastCounterRef = useRef(0);

  const commitTypedLetters = useCallback((next: string[]) => {
    typedLettersRef.current = next;
    setTypedLetters(next);
  }, []);

  const showToast = useCallback(
    (kind: ToastMessage['kind'], text: string, durationMs = 2400) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      const id = ++toastCounterRef.current;
      setToast({ id, kind, text });
      toastTimerRef.current = setTimeout(() => {
        setToast((cur) => (cur && cur.id === id ? null : cur));
      }, durationMs);
    },
    []
  );

  const flashHex = useCallback((ch: string) => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setFlashingLetter(ch);
    flashTimerRef.current = setTimeout(() => {
      setFlashingLetter(null);
    }, 140);
  }, []);

  const triggerShake = useCallback(() => {
    if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    setShaking(false);
    requestAnimationFrame(() => {
      setShaking(true);
      shakeTimerRef.current = setTimeout(() => {
        setShaking(false);
      }, 300);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    };
  }, []);

  const loadHive = useCallback(
    async (practiceMode: boolean, seed?: number) => {
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setLoadFailed(false);
      commitTypedLetters([]);
      setToast(null);

      try {
        const [savedStats, generated] = await Promise.all([
          getMetaValue<SpellingBeeStats>(SPELLING_BEE_META_KEYS.stats),
          getSpellingBeeHive({
            dateKey,
            practice: practiceMode,
            seed: practiceMode ? seed : undefined,
          }),
        ]);

        if (seq !== loadSeqRef.current) return;
        if (savedStats) setStats(savedStats);

        if (!generated) {
          setHive(null);
          setOuterLetters([]);
          setFoundIds([]);
          setScore(0);
          setLoadFailed(true);
          setLoading(false);
          return;
        }

        let restoredFoundIds: number[] = [];
        let restoredScore = 0;

        if (!practiceMode) {
          const savedRecord = await getMetaValue<SpellingBeeGameRecord>(
            SPELLING_BEE_META_KEYS.dailyForDate(dateKey)
          );
          if (seq !== loadSeqRef.current) return;
          if (
            savedRecord &&
            savedRecord.hiveKey === generated.hiveKey &&
            Array.isArray(savedRecord.foundIds)
          ) {
            const validWordMap = new Map(generated.words.map((w) => [w.id, w]));
            restoredFoundIds = savedRecord.foundIds.filter((id) =>
              validWordMap.has(id)
            );
            restoredScore = restoredFoundIds.reduce(
              (sum, id) => sum + (validWordMap.get(id)?.points ?? 0),
              0
            );
          }
        }

        setHive(generated);
        setOuterLetters(generated.outerLetters);
        setFoundIds(restoredFoundIds);
        setScore(restoredScore);
        setLoading(false);
      } catch {
        if (seq !== loadSeqRef.current) return;
        setLoadFailed(true);
        setLoading(false);
      }
    },
    [commitTypedLetters, dateKey, getSpellingBeeHive]
  );

  useEffect(() => {
    void loadHive(isPractice, isPractice ? practiceNonce : undefined);
  }, [isPractice, practiceNonce, loadHive]);

  const foundIdSet = useMemo(() => new Set<number>(foundIds), [foundIds]);

  const wordById = useMemo(() => {
    const map = new Map<number, SpellingBeeWord>();
    if (hive) {
      for (const w of hive.words) {
        map.set(w.id, w);
      }
    }
    return map;
  }, [hive]);

  const hiveLetterSet = useMemo(() => {
    if (!hive) return new Set<string>();
    return new Set<string>([hive.centerLetter, ...hive.outerLetters]);
  }, [hive]);

  const rankInfo = useMemo(
    () => getSpellingBeeRank(score, hive?.maxScore ?? 0),
    [score, hive?.maxScore]
  );

  const foundPangramCount = useMemo(() => {
    if (!hive) return 0;
    return hive.pangramIds.filter((id) => foundIdSet.has(id)).length;
  }, [hive, foundIdSet]);

  const displayedFoundWords = useMemo(() => {
    const items: SpellingBeeWord[] = [];
    for (const id of foundIds) {
      const w = wordById.get(id);
      if (w) items.push(w);
    }
    if (sortFoundMode === 'points') {
      return [...items].sort((a, b) => {
        if (a.isPangram !== b.isPangram) return a.isPangram ? -1 : 1;
        if (a.points !== b.points) return b.points - a.points;
        return a.headword.localeCompare(b.headword);
      });
    }
    // Recent first (foundIds appends newest at end)
    return [...items].reverse();
  }, [foundIds, wordById, sortFoundMode]);

  const handleAppendLetter = useCallback(
    (ch: string) => {
      if (!hive) return;
      if (typedLettersRef.current.length >= MAX_INPUT_LETTERS) return;
      void triggerHaptic('light');
      flashHex(ch);
      commitTypedLetters([...typedLettersRef.current, ch]);
    },
    [hive, flashHex, commitTypedLetters]
  );

  const handleDelete = useCallback(() => {
    if (typedLettersRef.current.length === 0) return;
    void triggerHaptic('light');
    commitTypedLetters(typedLettersRef.current.slice(0, -1));
  }, [commitTypedLetters]);

  const handleClear = useCallback(() => {
    if (typedLettersRef.current.length === 0) return;
    void triggerHaptic('light');
    commitTypedLetters([]);
  }, [commitTypedLetters]);

  const handleShuffle = useCallback(() => {
    if (outerLetters.length < 2) return;
    void triggerHaptic('light');
    setOuterLetters((prev) => {
      const shuffled = shuffleArray(prev);
      // Avoid identical order when possible
      if (shuffled.every((ch, idx) => ch === prev[idx])) {
        return [...prev.slice(1), prev[0]];
      }
      return shuffled;
    });
  }, [outerLetters.length]);

  const persistProgressAndStats = useCallback(
    async (
      activeHive: SpellingBeeHive,
      nextFoundIds: number[],
      nextScore: number,
      isPangram: boolean,
      practiceMode: boolean
    ) => {
      if (practiceMode) return;

      const record: SpellingBeeGameRecord = {
        dateKey,
        hiveKey: activeHive.hiveKey,
        centerLetter: activeHive.centerLetter,
        outerLetters: activeHive.outerLetters,
        foundIds: nextFoundIds,
        score: nextScore,
      };
      await setMetaValue(SPELLING_BEE_META_KEYS.dailyForDate(dateKey), record);

      const prev =
        (await getMetaValue<SpellingBeeStats>(SPELLING_BEE_META_KEYS.stats)) ?? {
          ...DEFAULT_SPELLING_BEE_STATS,
        };
      const isNewDay = prev.lastPlayedDate !== dateKey;
      const prevDay = getPreviousDateKey(dateKey);
      const nextStreak = isNewDay
        ? prev.lastPlayedDate === prevDay
          ? prev.currentStreak + 1
          : 1
        : prev.currentStreak;

      const updatedStats: SpellingBeeStats = {
        played: isNewDay ? prev.played + 1 : prev.played,
        bestScore: Math.max(prev.bestScore, nextScore),
        totalWordsFound: prev.totalWordsFound + 1,
        pangramsFound: prev.pangramsFound + (isPangram ? 1 : 0),
        currentStreak: nextStreak,
        maxStreak: Math.max(prev.maxStreak, nextStreak),
        lastPlayedDate: dateKey,
      };

      await setMetaValue(SPELLING_BEE_META_KEYS.stats, updatedStats);
      setStats(updatedStats);
    },
    [dateKey]
  );

  const handleSubmit = useCallback(() => {
    if (!hive) return;
    const raw = typedLettersRef.current.join('');
    if (!raw) return;

    const result = matchSpellingBeeGuess(hive, raw, foundIdSet);

    if (!result.ok) {
      void triggerHaptic('warning');
      triggerShake();
      switch (result.reason) {
        case 'too_short':
          showToast(
            'error',
            t('މަދުވެގެން 3 އަކުރު ޖަހާ', 'At least 3 consonants required', lang)
          );
          break;
        case 'missing_center':
          showToast(
            'error',
            t(
              `މެދު އަކުރު "${hive.centerLetter}" ހިމަނާ`,
              `Must include center letter "${hive.centerLetter}"`,
              lang
            )
          );
          break;
        case 'invalid_letter':
          showToast(
            'error',
            t('މި ކޮށާރުގައި ނެތް އަކުރެއް', 'Contains a letter outside this hive', lang)
          );
          break;
        case 'already_found':
          showToast(
            'info',
            t('މި ލަފުޒު ކުރިން ހޯދިއްޖެ!', 'Already found!', lang)
          );
          commitTypedLetters([]);
          break;
        case 'not_in_list':
          showToast(
            'error',
            t('މި ކޮށާރުގެ ލިސްޓުގައި ނެތް', 'Not in word list', lang)
          );
          commitTypedLetters([]);
          break;
      }
      return;
    }

    const nextFoundIds = [...foundIds, result.word.id];
    const nextScore = score + result.points;
    const prevRankKey = rankInfo.key;
    const nextRank = getSpellingBeeRank(nextScore, hive.maxScore);
    const rankedUp = nextRank.key !== prevRankKey;

    setFoundIds(nextFoundIds);
    setScore(nextScore);
    commitTypedLetters([]);
    onLogActivity?.(1);

    if (result.isPangram) {
      void triggerHaptic('success');
      showToast(
        'pangram',
        t(
          `ޕެންގްރާމް! ${result.word.headword} (+${result.points})`,
          `Pangram! ${result.word.headword} (+${result.points} pts)`,
          lang
        ),
        3200
      );
    } else if (rankedUp) {
      void triggerHaptic('success');
      showToast(
        'success',
        t(
          `އައު ދަރަޖަ: ${nextRank.labelDv}! (+${result.points})`,
          `Rank up: ${nextRank.labelEn}! (+${result.points} pts)`,
          lang
        ),
        2800
      );
    } else {
      void triggerHaptic('medium');
      showToast(
        'success',
        t(
          `މޮޅު! ${result.word.headword} (+${result.points})`,
          `Nice! ${result.word.headword} (+${result.points} pts)`,
          lang
        ),
        2000
      );
    }

    void persistProgressAndStats(
      hive,
      nextFoundIds,
      nextScore,
      result.isPangram,
      isPractice
    );
  }, [
    hive,
    foundIdSet,
    foundIds,
    score,
    rankInfo.key,
    lang,
    showToast,
    triggerShake,
    commitTypedLetters,
    onLogActivity,
    persistProgressAndStats,
    isPractice,
  ]);

  const handleShare = useCallback(async () => {
    if (!hive) return;
    const text = buildSpellingBeeShareText(hive, foundIds, score, lang);
    const title = t('ބަސް-ކޮށާރު', 'Bas-Koshaaru', lang);
    const preferWebShare =
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      (isNativePlatform() ||
        navigator.maxTouchPoints > 0 ||
        (typeof window !== 'undefined' &&
          window.matchMedia?.('(pointer: coarse)').matches));

    if (preferWebShare) {
      try {
        await navigator.share({ title, text });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Fall through to clipboard copy
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      showToast(
        'info',
        t('ނަތީޖާ ކޮޕީވެއްޖެ!', 'Score copied to clipboard!', lang)
      );
    } catch {
      showToast('info', text, 4000);
    }
  }, [hive, foundIds, score, lang, showToast]);

  // Physical Keyboard Listener (Thaana direct consonants + QWERTY consonants; strips/ignores fili)
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (isOverlayOpen || document.querySelector('[aria-modal="true"]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (!hive) return;

    const isEditableElement = (el: EventTarget | Element | null): boolean => {
      if (!(el instanceof Element)) return false;
      if (el instanceof HTMLElement && el.isContentEditable) return true;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    if (isEditableElement(e.target) || isEditableElement(document.activeElement)) {
      return;
    }

    const activeEl =
      document.activeElement instanceof Element ? document.activeElement : null;
    const inShellNav = Boolean(activeEl?.closest('header, nav, aside'));

    if (e.key === 'Escape') {
      if (typedLettersRef.current.length > 0) {
        e.preventDefault();
        handleClear();
      }
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      handleDelete();
      return;
    }

    if (e.key === 'Enter') {
      if (inShellNav) return;
      if (
        activeEl instanceof HTMLButtonElement &&
        typedLettersRef.current.length === 0 &&
        activeEl.matches?.(':focus-visible')
      ) {
        return;
      }
      e.preventDefault();
      handleSubmit();
      return;
    }

    if (e.key === ' ') {
      if (inShellNav) return;
      e.preventDefault();
      handleShuffle();
      return;
    }

    // Direct OS Thaana input
    if (isDirectThaanaInputChar(e.key)) {
      e.preventDefault();
      if (THAANA_FILI_SET.has(e.key)) {
        // Gracefully ignore fili so users typing vocalized Dhivehi don't get errors
        return;
      }
      if (THAANA_CONSONANT_SET.has(e.key)) {
        if (hiveLetterSet.has(e.key)) {
          handleAppendLetter(e.key);
        } else {
          void triggerHaptic('warning');
          triggerShake();
          showToast(
            'error',
            t(
              `"${e.key}" މި ކޮށާރުގައި ނެތް`,
              `"${e.key}" is not in this hive`,
              lang
            ),
            1500
          );
        }
      }
      return;
    }

    // Ignore QWERTY fili keys gracefully (so users typing phonetic vowels smoothly build base letters)
    if (THAANA_QWERTY_FILI[e.key]) {
      e.preventDefault();
      return;
    }

    // Standard Koshaaru Thaana QWERTY consonant mapping
    const mapped = THAANA_QWERTY_CONSONANTS[e.key];
    if (mapped) {
      e.preventDefault();
      if (hiveLetterSet.has(mapped)) {
        handleAppendLetter(mapped);
      } else {
        void triggerHaptic('warning');
        triggerShake();
        showToast(
          'error',
          t(
            `"${mapped}" މި ކޮށާރުގައި ނެތް`,
            `"${mapped}" is not in this hive`,
            lang
          ),
          1500
        );
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (loading) {
    return (
      <section
        aria-busy="true"
        className="flex min-h-[340px] flex-col items-center justify-center gap-3 rounded-3xl border border-[#E4DCCE] bg-white p-6 text-center shadow-xs dark:border-[#213840] dark:bg-[#132329]"
      >
        <Loader2 className="h-7 w-7 animate-spin text-[#0D6E6E] dark:text-[#2DD4BF]" />
        <p className="text-xs font-semibold text-[#52636A] dark:text-[#9BB0B8]">
          {t('ބަސް-ކޮށާރު ތައްޔާރުކުރަނީ...', 'Building today’s hive...', lang)}
        </p>
      </section>
    );
  }

  if (loadFailed || !hive) {
    return (
      <section
        dir={textDir}
        className="rounded-3xl border border-[#E4DCCE] bg-white p-6 text-center shadow-xs dark:border-[#213840] dark:bg-[#132329]"
      >
        <Hexagon className="mx-auto mb-2 h-8 w-8 text-[#D95D39] dark:text-[#FB923C]" />
        <p className="text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
          {t('ކޮށާރު ލޯޑުނުކުރެވުނު', 'Unable to load Spelling Bee hive', lang)}
        </p>
        <button
          type="button"
          onClick={() => void loadHive(isPractice, isPractice ? practiceNonce : undefined)}
          className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0A5959] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{t('އަލުން މަސައްކަތްކުރޭ', 'Try Again', lang)}</span>
        </button>
      </section>
    );
  }

  const allFound = foundIds.length === hive.words.length && hive.words.length > 0;

  return (
    <section className="overflow-hidden rounded-3xl border border-[#E4DCCE] bg-white p-3 sm:p-5 shadow-xs dark:border-[#213840] dark:bg-[#132329]">
      {/* Top Bar: Stats + Mode Switcher + Share */}
      <div
        dir={textDir}
        className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[#52636A] dark:text-[#9BB0B8]">
          <span className="inline-flex items-center gap-1 font-semibold text-[#142126] dark:text-[#F1F5F9]">
            <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            {t('އެންމެ މަތި:', 'Best:', lang)} {stats.bestScore}
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-[#142126] dark:text-[#F1F5F9]">
            <Flame className="h-3.5 w-3.5 shrink-0 text-[#D95D39] dark:text-[#FB923C]" />
            {t('ސްޓްރީކް:', 'Streak:', lang)} {stats.currentStreak}
          </span>
          <span className="hidden sm:inline text-[#52636A] dark:text-[#9BB0B8]">
            · {t('ޖުމްލަ ލަފުޒު:', 'Found:', lang)} {stats.totalWordsFound}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleShare()}
            title={t('ނަތީޖާ ޝެއަރކުރޭ', 'Share Score', lang)}
            className="inline-flex cursor-pointer touch-manipulation items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E]/50 hover:bg-[#EFE7DA] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]"
          >
            <Share2 className="h-3.5 w-3.5 text-[#0D6E6E] dark:text-[#2DD4BF]" />
            <span>{t('ޝެއަރ', 'Share', lang)}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPractice((v) => !v)}
            className={`cursor-pointer touch-manipulation rounded-xl border px-2.5 py-1 text-[11px] sm:text-xs font-semibold transition ${
              isPractice
                ? 'border-[#D95D39] bg-[#D95D39]/12 text-[#B84524] hover:bg-[#D95D39]/20 dark:border-[#FB923C] dark:bg-[#FB923C]/15 dark:text-[#FB923C] dark:hover:bg-[#FB923C]/25'
                : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:bg-[#EFE7DA] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640]'
            }`}
          >
            {isPractice
              ? t('ދުވަހުގެ ކޮށާރު', 'Back to Daily', lang)
              : t('ތަމްރީނު', 'Practice', lang)}
          </button>

          {isPractice && (
            <button
              type="button"
              onClick={() => setPracticeNonce((n) => n + 1)}
              className="inline-flex cursor-pointer touch-manipulation items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#142126] transition hover:bg-[#EFE7DA] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:bg-[#1E3640]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('އައު ކޮށާރެއް', 'New Hive', lang)}</span>
            </button>
          )}
        </div>
      </div>

      {/* Rank Progress Bar */}
      <div
        dir={textDir}
        className="mb-3.5 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3.5 py-2.5 dark:border-[#213840] dark:bg-[#0F1E24]"
      >
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-bold ${
                rankInfo.key === 'queen_bee'
                  ? 'bg-[#D95D39]/15 text-[#B84524] dark:bg-[#FB923C]/20 dark:text-[#FB923C]'
                  : 'bg-[#0D6E6E]/12 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
              }`}
            >
              {rankInfo.key === 'queen_bee' && <Sparkles className="h-3.5 w-3.5" />}
              {lang === 'en' ? rankInfo.labelEn : rankInfo.labelDv}
            </span>
            <span className="text-xs font-bold text-[#142126] dark:text-[#F1F5F9]">
              {score} / {hive.maxScore} {t('ޕޮއިންޓް', 'pts', lang)}
            </span>
          </div>

          <span className="text-[11px] font-medium text-[#52636A] dark:text-[#9BB0B8]">
            {rankInfo.nextRankKey
              ? t(
                  `${rankInfo.nextRankLabelDv} އަށް ${rankInfo.pointsToNext} ޕޮއިންޓް`,
                  `${rankInfo.pointsToNext} pts to ${rankInfo.nextRankLabelEn}`,
                  lang
                )
              : t('މުޅި ކޮށާރު ފުރިހަމަވެއްޖެ!', 'Hive mastered!', lang)}
          </span>
        </div>

        {/* Progress track with 5 rank milestone dots */}
        <div className="relative flex h-5 items-center" dir="ltr">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E4DCCE] dark:bg-[#213840]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                rankInfo.key === 'queen_bee'
                  ? 'bg-[#D95D39] dark:bg-[#FB923C]'
                  : 'bg-[#0D6E6E] dark:bg-[#2DD4BF]'
              }`}
              style={{ width: `${rankInfo.progressPct}%` }}
            />
          </div>
          {SPELLING_BEE_RANKS.map((r) => {
            const reached = rankInfo.progressPct >= r.thresholdPct && (score > 0 || r.thresholdPct === 0);
            const isCurrent = rankInfo.key === r.key;
            return (
              <span
                key={r.key}
                title={`${lang === 'en' ? r.labelEn : r.labelDv} (${r.thresholdPct}%)`}
                style={{ left: `${r.thresholdPct}%` }}
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-all ${
                  isCurrent
                    ? 'h-4 w-4 border-white bg-[#D95D39] shadow-xs dark:border-[#0F1E24] dark:bg-[#FB923C]'
                    : reached
                    ? 'h-3 w-3 border-white bg-[#0D6E6E] dark:border-[#0F1E24] dark:bg-[#2DD4BF]'
                    : 'h-2.5 w-2.5 border-[#FAF7F2] bg-[#C8BFB0] dark:border-[#0F1E24] dark:bg-[#324E58]'
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* Main Responsive 2-Column Layout: Honeycomb + Controls | Found Words */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_1fr] lg:items-start">
        {/* Left/Top: Input + Toast + Honeycomb + Action Buttons */}
        <div className="flex flex-col items-center">
          {/* Transient Feedback Toast (fixed min-height prevents layout jump) */}
          <div className="mb-1.5 flex min-h-[28px] w-full items-center justify-center">
            {toast ? (
              <div
                role="status"
                aria-live="polite"
                dir={textDir}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-xs font-bold shadow-2xs transition ${
                  toast.kind === 'pangram'
                    ? 'bg-[#D95D39] text-white dark:bg-[#FB923C] dark:text-[#0B161A]'
                    : toast.kind === 'success'
                    ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                    : toast.kind === 'error'
                    ? 'bg-rose-600/12 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                    : 'bg-[#F2ECE1] text-[#142126] dark:bg-[#182C33] dark:text-[#F1F5F9]'
                }`}
              >
                {toast.kind === 'pangram' && <Sparkles className="h-3.5 w-3.5 shrink-0" />}
                <span>{toast.text}</span>
              </div>
            ) : (
              <p
                dir={textDir}
                className="text-center text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
              >
                {t(
                  'ފިލި ނުލާ މައި އަކުރުތަކުން ލަފުޒު ހަދާ (3+ އަކުރު)',
                  'Form 3+ letter words using base consonants (fili auto-matched)',
                  lang
                )}
              </p>
            )}
          </div>

          {/* Live Typed Base-Consonant Display (RTL) */}
          <div
            dir="rtl"
            className={`relative mb-2 flex min-h-[46px] w-full max-w-[290px] items-center justify-center rounded-2xl border bg-[#FAF7F2] px-9 py-1.5 transition-colors dark:bg-[#0F1E24] ${
              shaking
                ? 'animate-[koshaaru-shake_0.28s_ease-in-out] border-rose-500/70 dark:border-rose-400/70'
                : 'border-[#E4DCCE] dark:border-[#213840]'
            }`}
          >
            {typedLetters.length === 0 ? (
              <span
                dir={textDir}
                className="text-xs font-medium text-[#52636A]/70 dark:text-[#9BB0B8]/70"
              >
                {t('އަކުރުތަކަށް ފިތާ...', 'Tap letters or type...', lang)}
              </span>
            ) : (
              <>
                <div className="font-display-thaana flex flex-wrap items-center justify-center gap-0.5 text-2xl sm:text-3xl font-bold leading-normal tracking-wide">
                  {typedLetters.map((ch, idx) => (
                    <span
                      key={`${ch}-${idx}`}
                      className={
                        ch === hive.centerLetter
                          ? 'text-[#0D6E6E] dark:text-[#2DD4BF]'
                          : 'text-[#142126] dark:text-[#F1F5F9]'
                      }
                    >
                      {ch}
                    </span>
                  ))}
                  <span className="ml-0.5 inline-block h-6 w-0.5 animate-pulse rounded-full bg-[#D95D39] dark:bg-[#FB923C]" />
                </div>
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label={t('ލިޔުން ފޮހެލާ', 'Clear letters', lang)}
                  title={t('ލިޔުން ފޮހެލާ (Esc)', 'Clear (Esc)', lang)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 cursor-pointer touch-manipulation items-center justify-center rounded-full text-[#52636A] transition hover:bg-[#E4DCCE]/80 hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>

          {/* 7-Hex Honeycomb */}
          <div
            className="relative mx-auto my-1 w-full max-w-[248px] sm:max-w-[272px]"
            style={{ aspectRatio: '260 / 236' }}
            dir="ltr"
          >
            <HexTileButton
              letter={hive.centerLetter}
              isCenter
              isFlashing={flashingLetter === hive.centerLetter}
              leftPct={50}
              topPct={50}
              onPress={handleAppendLetter}
            />
            {outerLetters.slice(0, 6).map((letter, idx) => {
              const pos = OUTER_HEX_POSITIONS[idx];
              return (
                <HexTileButton
                  key={`${letter}-${idx}`}
                  letter={letter}
                  isCenter={false}
                  isFlashing={flashingLetter === letter}
                  leftPct={pos.leftPct}
                  topPct={pos.topPct}
                  onPress={handleAppendLetter}
                />
              );
            })}
          </div>

          {/* Action Controls: Delete | Shuffle | Enter */}
          <div className="mt-2.5 flex w-full max-w-[288px] items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleDelete}
              disabled={typedLetters.length === 0}
              className="inline-flex flex-1 cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2.5 text-xs font-bold text-[#142126] transition hover:bg-[#EFE7DA] disabled:cursor-not-allowed disabled:opacity-45 dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:bg-[#1E3640]"
            >
              <Delete className="h-4 w-4 shrink-0" />
              <span>{t('ފޮހެލާ', 'Delete', lang)}</span>
            </button>

            <button
              type="button"
              onClick={handleShuffle}
              aria-label={t('އަކުރުތައް އޮޅުވާލާ', 'Shuffle outer letters', lang)}
              title={t('އަކުރުތައް އޮޅުވާލާ (Space)', 'Shuffle (Space)', lang)}
              className="inline-flex h-10 w-10 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] transition hover:border-[#0D6E6E]/50 hover:bg-[#EFE7DA] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]"
            >
              <Shuffle className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleSubmit}
              disabled={typedLetters.length === 0}
              className="inline-flex flex-1 cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-2xl bg-[#0D6E6E] px-3 py-2.5 text-xs font-bold text-white transition hover:bg-[#0A5959] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
            >
              <CornerDownLeft className="h-4 w-4 shrink-0" />
              <span>{t('ޗެކްކުރޭ', 'Enter', lang)}</span>
            </button>
          </div>

          <p
            dir={textDir}
            className="mt-2 hidden sm:block text-center text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
          >
            {t(
              'ތާނަ ނުވަތަ QWERTY ކީބޯޑު · Space: އޮޅުވާލާ · Esc: ފޮހެލާ · Enter: ޗެކްކުރޭ',
              'Thaana or QWERTY keyboard · Space: shuffle · Esc: clear · Enter: submit',
              lang
            )}
          </p>
        </div>

        {/* Right/Bottom: Found Words Panel */}
        <div
          dir={textDir}
          className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-3 sm:p-4 dark:border-[#213840] dark:bg-[#0F1E24]"
        >
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
                {t(
                  `ހޯދުނު ލަފުޒުތައް (${foundIds.length} / ${hive.words.length})`,
                  `Found Words (${foundIds.length} / ${hive.words.length})`,
                  lang
                )}
              </h2>
              <p className="text-[11px] text-[#52636A] dark:text-[#9BB0B8]">
                {t(
                  `ޕެންގްރާމް: ${foundPangramCount} / ${hive.pangramIds.length}`,
                  `Pangrams: ${foundPangramCount} / ${hive.pangramIds.length}`,
                  lang
                )}
              </p>
            </div>

            {foundIds.length > 1 && (
              <div className="flex items-center gap-1 rounded-xl border border-[#E4DCCE] bg-white p-0.5 text-[11px] dark:border-[#213840] dark:bg-[#132329]">
                <button
                  type="button"
                  onClick={() => setSortFoundMode('recent')}
                  className={`cursor-pointer rounded-lg px-2 py-0.5 font-semibold transition ${
                    sortFoundMode === 'recent'
                      ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                      : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {t('ފަހުގެ', 'Recent', lang)}
                </button>
                <button
                  type="button"
                  onClick={() => setSortFoundMode('points')}
                  className={`cursor-pointer rounded-lg px-2 py-0.5 font-semibold transition ${
                    sortFoundMode === 'points'
                      ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                      : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {t('ޕޮއިންޓް', 'Points', lang)}
                </button>
              </div>
            )}
          </div>

          {allFound && (
            <div className="mb-2.5 flex items-center gap-2 rounded-xl border border-[#D95D39]/35 bg-[#D95D39]/10 px-3 py-2 text-xs font-bold text-[#B84524] dark:border-[#FB923C]/40 dark:bg-[#FB923C]/15 dark:text-[#FB923C]">
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>
                {t(
                  'މަރުޙަބާ! ކޮށާރު ރާނީ — ހުރިހާ ލަފުޒެއް ހޯދައިފި!',
                  'Queen Bee! You found every single word in this hive!',
                  lang
                )}
              </span>
            </div>
          )}

          {displayedFoundWords.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E4DCCE] bg-white/60 px-3 py-5 text-center text-xs text-[#52636A] dark:border-[#213840] dark:bg-[#132329]/60 dark:text-[#9BB0B8]">
              {t(
                `މެދު އަކުރު "${hive.centerLetter}" ހިމަނައިގެން ފުރަތަމަ ލަފުޒު ހޯދާ!`,
                `Find your first word using center letter "${hive.centerLetter}"!`,
                lang
              )}
            </div>
          ) : (
            <ul className="koshaaru-strip-scroll grid max-h-[300px] grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2 lg:max-h-[360px]">
              {displayedFoundWords.map((word) => (
                <li key={word.id}>
                  <button
                    type="button"
                    onClick={() => onInspectId(word.id)}
                    className={`group flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start transition ${
                      word.isPangram
                        ? 'border-[#D95D39]/45 bg-[#D95D39]/8 hover:bg-[#D95D39]/14 dark:border-[#FB923C]/45 dark:bg-[#FB923C]/12 dark:hover:bg-[#FB923C]/20'
                        : 'border-[#E4DCCE] bg-white hover:border-[#0D6E6E]/45 hover:bg-[#F7F3EC] dark:border-[#213840] dark:bg-[#132329] dark:hover:border-[#2DD4BF]/45 dark:hover:bg-[#1E3640]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          dir="rtl"
                          className="font-display-thaana truncate text-base font-bold text-[#142126] group-hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:group-hover:text-[#2DD4BF]"
                        >
                          {word.headword}
                        </span>
                        {word.isPangram && (
                          <span
                            title={t('ޕެންގްރާމް', 'Pangram', lang)}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[#D95D39] px-1.5 py-0.5 text-[10px] font-bold text-white dark:bg-[#FB923C] dark:text-[#0B161A]"
                          >
                            <Star className="h-2.5 w-2.5 fill-current" />
                          </span>
                        )}
                      </div>
                      {(settings.showRomanization || (settings.showEnglish && word.enGloss)) && (
                        <div
                          dir="ltr"
                          className="truncate text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                        >
                          {settings.showRomanization && (
                            <span className="font-medium">{word.romanized}</span>
                          )}
                          {settings.showRomanization && settings.showEnglish && word.enGloss && (
                            <span className="mx-1 opacity-60">·</span>
                          )}
                          {settings.showEnglish && word.enGloss && (
                            <span className="text-[#0D6E6E] dark:text-[#2DD4BF]">
                              {word.enGloss}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <span
                      className={`shrink-0 rounded-lg px-1.5 py-0.5 text-[11px] font-bold ${
                        word.isPangram
                          ? 'bg-[#D95D39]/15 text-[#B84524] dark:bg-[#FB923C]/20 dark:text-[#FB923C]'
                          : 'bg-[#0D6E6E]/10 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                      }`}
                    >
                      +{word.points}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
