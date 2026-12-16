import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Flame,
  Loader2,
  Play,
  RotateCcw,
  Share2,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Star,
  Timer,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  DictionaryEntry,
  GamePools,
  UserSettings,
} from '../types/dictionary.ts';
import {
  CATEGORY_KEYS,
  CATEGORY_META,
  formatBiLabel,
  getUiDirection,
  t,
} from '../lib/labels.ts';
import { CategoryIcon } from '../components/CategoryIcon.tsx';
import { triggerHaptic } from '../lib/native.ts';
import { getMetaValue, setMetaValue } from '../storage/db.ts';
import {
  DEFAULT_TOPIC_QUIZ_STATS,
  buildQuizQuestions,
  buildTopicQuizShareText,
  recordTopicQuizStats,
  sampleCandidateIdsForTopic,
  type QuizDirection,
  type QuizMode,
  type QuizQuestion,
  type QuizTopic,
  type TopicQuizStats,
} from '../lib/topicQuiz.ts';

export interface TopicQuizGameProps {
  settings: UserSettings;
  gamePools: GamePools;
  getEntries: (ids: number[]) => Promise<DictionaryEntry[]>;
  bookmarkSet: Set<number>;
  srsSet: Set<number>;
  onToggleBookmark: (entryId: number) => void;
  onAddToSrs: (entryId: number) => void;
  onInspectId: (entryId: number) => void;
  isOverlayOpen?: boolean;
}

type QuizPhase = 'setup' | 'playing' | 'review';

interface AnsweredRecord {
  question: QuizQuestion;
  selectedIndex: number;
  isCorrect: boolean;
}

const SPRINT_COUNT = 10;
const BLITZ_SECONDS = 60;
const BLITZ_INITIAL_BATCH = 30;
const BLITZ_REPLENISH_THRESHOLD = 5;
const ADVANCE_DELAY_MS = 650;
const STATS_META_KEY = 'topic_quiz_stats';

export function TopicQuizGame({
  settings,
  gamePools,
  getEntries,
  bookmarkSet,
  srsSet,
  onToggleBookmark,
  onAddToSrs,
  onInspectId,
  isOverlayOpen = false,
}: TopicQuizGameProps) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);

  // Persistent stats
  const [stats, setStats] = useState<TopicQuizStats>(DEFAULT_TOPIC_QUIZ_STATS);

  // Setup configuration
  const [topic, setTopic] = useState<QuizTopic>('all');
  const [mode, setMode] = useState<QuizMode>('sprint10');
  const [direction, setDirection] = useState<QuizDirection>('dv-en');

  // Session state
  const [phase, setPhase] = useState<QuizPhase>('setup');
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [maxStreak, setMaxStreak] = useState(0);
  const [answered, setAnswered] = useState<AnsweredRecord[]>([]);
  const [timeLeft, setTimeLeft] = useState(BLITZ_SECONDS);
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  // Refs for clean timer management & fresh state inside async callbacks
  const candidatePoolRef = useRef<DictionaryEntry[]>([]);
  const shownEntryIdsRef = useRef<Set<number>>(new Set());
  const advanceTimerRef = useRef<number | null>(null);
  const blitzIntervalRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);
  const blitzEndTimeRef = useRef<number>(0);
  const statsRecordedRef = useRef<boolean>(false);

  const liveScoreRef = useRef(0);
  const liveAnsweredCountRef = useRef(0);
  const liveMaxStreakRef = useRef(0);
  const activeTopicRef = useRef<QuizTopic>(topic);
  const activeModeRef = useRef<QuizMode>(mode);
  const activeDirectionRef = useRef<QuizDirection>(direction);

  const clearTimers = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    if (blitzIntervalRef.current !== null) {
      window.clearInterval(blitzIntervalRef.current);
      blitzIntervalRef.current = null;
    }
  }, []);

  // Load saved stats from IndexedDB on mount
  useEffect(() => {
    let active = true;
    void getMetaValue<TopicQuizStats>(STATS_META_KEY).then((saved) => {
      if (!active || !saved) return;
      setStats({
        ...DEFAULT_TOPIC_QUIZ_STATS,
        ...saved,
        byTopic: { ...(saved.byTopic ?? {}) },
      });
    });
    return () => {
      active = false;
    };
  }, []);

  // Cleanup all timers on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current);
      }
    };
  }, [clearTimers]);

  // Topic pool counts from gamePools.categoryPools
  const totalCategorizedCount = useMemo(() => {
    const pools = gamePools.categoryPools;
    if (!pools) return gamePools.dailyCuratedIds.length;
    const uniqueIds = new Set<number>();
    for (const cat of CATEGORY_KEYS) {
      const list = pools[cat] ?? [];
      for (const id of list) uniqueIds.add(id);
    }
    return uniqueIds.size || gamePools.dailyCuratedIds.length;
  }, [gamePools]);

  const topicDisplayLabel = useMemo(() => {
    if (topic === 'all') {
      return t('ހުރިހާ މައުޟޫޢެއް', 'All Topics Mix', lang);
    }
    return formatBiLabel(CATEGORY_META[topic].shortLabel, lang);
  }, [topic, lang]);

  const topicShareLabel = useMemo(() => {
    if (topic === 'all') return 'All Topics Mix';
    return CATEGORY_META[topic].shortLabel.en;
  }, [topic]);

  const finishQuiz = useCallback(
    (finalScore: number, finalAnsweredCount: number, finalMaxStreak: number) => {
      clearTimers();
      setSelectedIndex(null);
      setPhase('review');

      if (statsRecordedRef.current) return;
      statsRecordedRef.current = true;

      const curTopic = activeTopicRef.current;
      const curMode = activeModeRef.current;

      void (async () => {
        const saved = await getMetaValue<TopicQuizStats>(STATS_META_KEY);
        const base: TopicQuizStats = saved
          ? {
              ...DEFAULT_TOPIC_QUIZ_STATS,
              ...saved,
              byTopic: { ...(saved.byTopic ?? {}) },
            }
          : { ...DEFAULT_TOPIC_QUIZ_STATS, byTopic: {} };

        const updated = recordTopicQuizStats(
          base,
          curTopic,
          curMode,
          finalScore,
          finalAnsweredCount,
          finalMaxStreak
        );
        await setMetaValue(STATS_META_KEY, updated);
        setStats(updated);
      })();
    },
    [clearTimers]
  );

  const replenishBlitzQuestions = useCallback((seedOffset: number) => {
    const pool = candidatePoolRef.current;
    if (pool.length < 4) return;

    const unseen = pool.filter((e) => !shownEntryIdsRef.current.has(e.id));
    const seed = (Date.now() + seedOffset * 997) >>> 0;
    let nextBatch = buildQuizQuestions(
      unseen.length >= 12 ? unseen : pool,
      activeTopicRef.current,
      activeDirectionRef.current,
      25,
      seed
    );

    if (nextBatch.length === 0) {
      // Cycle cleanly through the full candidate pool if unseen entries ran out
      shownEntryIdsRef.current.clear();
      nextBatch = buildQuizQuestions(
        pool,
        activeTopicRef.current,
        activeDirectionRef.current,
        25,
        seed + 131
      );
    }

    if (nextBatch.length > 0) {
      for (const q of nextBatch) {
        shownEntryIdsRef.current.add(q.entry.id);
      }
      setQuestions((prev) => [...prev, ...nextBatch]);
    }
  }, []);

  const startQuiz = useCallback(
    async (
      targetTopic: QuizTopic = topic,
      targetMode: QuizMode = mode,
      targetDirection: QuizDirection = direction
    ) => {
      clearTimers();
      setIsLoading(true);
      setLoadError(null);
      setShareMsg(null);

      try {
        const baseSeed = Date.now() >>> 0;
        let sampleIds = sampleCandidateIdsForTopic(
          gamePools,
          targetTopic,
          120,
          baseSeed
        );
        let loaded = sampleIds.length > 0 ? await getEntries(sampleIds) : [];

        const neededCount =
          targetMode === 'sprint10' ? SPRINT_COUNT : BLITZ_INITIAL_BATCH;
        let built = buildQuizQuestions(
          loaded,
          targetTopic,
          targetDirection,
          neededCount,
          baseSeed
        );

        // Fallback wider sample if initial 120 had too few English-glossed entries
        if (built.length < (targetMode === 'sprint10' ? SPRINT_COUNT : 8)) {
          sampleIds = sampleCandidateIdsForTopic(
            gamePools,
            targetTopic,
            260,
            baseSeed + 7919
          );
          loaded = sampleIds.length > 0 ? await getEntries(sampleIds) : [];
          built = buildQuizQuestions(
            loaded,
            targetTopic,
            targetDirection,
            neededCount,
            baseSeed + 17
          );
        }

        if (built.length === 0) {
          setLoadError(
            t(
              'މި މައުޟޫޢުގައި ކުއިޒްއަށް ފުދޭވަރަށް ބަސްތައް ނެތް. އެހެން މައުޟޫޢެއް ނަގާ.',
              'Not enough quiz-ready entries in this topic yet. Try another topic.',
              lang
            )
          );
          setIsLoading(false);
          return;
        }

        candidatePoolRef.current = loaded;
        shownEntryIdsRef.current = new Set(built.map((q) => q.entry.id));
        activeTopicRef.current = targetTopic;
        activeModeRef.current = targetMode;
        activeDirectionRef.current = targetDirection;
        statsRecordedRef.current = false;

        liveScoreRef.current = 0;
        liveAnsweredCountRef.current = 0;
        liveMaxStreakRef.current = 0;

        setQuestions(built);
        setCurrentIndex(0);
        setSelectedIndex(null);
        setScore(0);
        setStreak(0);
        setMaxStreak(0);
        setAnswered([]);
        setTimeLeft(BLITZ_SECONDS);
        setPhase('playing');

        if (targetMode === 'blitz60') {
          blitzEndTimeRef.current = Date.now() + BLITZ_SECONDS * 1000;
          blitzIntervalRef.current = window.setInterval(() => {
            const remaining = Math.max(
              0,
              Math.ceil((blitzEndTimeRef.current - Date.now()) / 1000)
            );
            setTimeLeft(remaining);
            if (remaining <= 0) {
              void triggerHaptic('medium');
              finishQuiz(
                liveScoreRef.current,
                liveAnsweredCountRef.current,
                liveMaxStreakRef.current
              );
            }
          }, 250);
        }
      } catch {
        setLoadError(
          t(
            'ކުއިޒް ލޯޑުކުރުމުގައި މައްސަލައެއް ދިމާވެއްޖެ.',
            'Could not load quiz entries. Please try again.',
            lang
          )
        );
      } finally {
        setIsLoading(false);
      }
    },
    [clearTimers, direction, finishQuiz, gamePools, getEntries, lang, mode, topic]
  );

  const handleQuitToSetup = useCallback(() => {
    clearTimers();
    setSelectedIndex(null);
    setPhase('setup');
  }, [clearTimers]);

  const currentQuestion = questions[currentIndex] ?? null;

  const handleSelectOption = useCallback(
    (optionIndex: number) => {
      if (phase !== 'playing' || selectedIndex !== null || !currentQuestion) {
        return;
      }
      if (optionIndex < 0 || optionIndex >= currentQuestion.options.length) {
        return;
      }

      const isCorrect = optionIndex === currentQuestion.correctIndex;
      const nextScore = isCorrect ? score + 1 : score;
      const nextStreak = isCorrect ? streak + 1 : 0;
      const nextMaxStreak = Math.max(maxStreak, nextStreak);
      const nextAnsweredCount = answered.length + 1;

      liveScoreRef.current = nextScore;
      liveAnsweredCountRef.current = nextAnsweredCount;
      liveMaxStreakRef.current = nextMaxStreak;

      setSelectedIndex(optionIndex);
      setScore(nextScore);
      setStreak(nextStreak);
      setMaxStreak(nextMaxStreak);
      setAnswered((prev) => [
        ...prev,
        {
          question: currentQuestion,
          selectedIndex: optionIndex,
          isCorrect,
        },
      ]);

      void triggerHaptic(isCorrect ? 'success' : 'warning');

      const nextIndex = currentIndex + 1;
      const isSprintFinished =
        activeModeRef.current === 'sprint10' && nextIndex >= questions.length;

      if (
        activeModeRef.current === 'blitz60' &&
        nextIndex >= questions.length - BLITZ_REPLENISH_THRESHOLD
      ) {
        replenishBlitzQuestions(nextIndex);
      }

      advanceTimerRef.current = window.setTimeout(() => {
        advanceTimerRef.current = null;
        if (isSprintFinished) {
          finishQuiz(nextScore, nextAnsweredCount, nextMaxStreak);
          return;
        }
        setSelectedIndex(null);
        setCurrentIndex(nextIndex);
      }, ADVANCE_DELAY_MS);
    },
    [
      answered.length,
      currentIndex,
      currentQuestion,
      finishQuiz,
      maxStreak,
      phase,
      questions.length,
      replenishBlitzQuestions,
      score,
      selectedIndex,
      streak,
    ]
  );

  // Physical keyboard 1-4 handler while playing
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (phase !== 'playing' || selectedIndex !== null) return;
    if (isOverlayOpen || document.querySelector('[aria-modal="true"]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return;

    const isEditableElement = (el: EventTarget | Element | null): boolean => {
      if (!(el instanceof Element)) return false;
      if (el instanceof HTMLElement && el.isContentEditable) return true;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    if (isEditableElement(e.target) || isEditableElement(document.activeElement)) {
      return;
    }

    if (['1', '2', '3', '4'].includes(e.key)) {
      const idx = Number(e.key) - 1;
      if (currentQuestion && idx < currentQuestion.options.length) {
        e.preventDefault();
        handleSelectOption(idx);
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleShare = useCallback(async () => {
    const text = buildTopicQuizShareText(
      topicShareLabel,
      activeModeRef.current,
      score,
      answered.length,
      maxStreak
    );
    try {
      await navigator.clipboard.writeText(text);
      setShareMsg(t('ނަތީޖާ ކޮޕީވެއްޖެ!', 'Result copied to clipboard!', lang));
    } catch {
      setShareMsg(text);
    }
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
    }
    shareTimerRef.current = window.setTimeout(() => {
      setShareMsg(null);
      shareTimerRef.current = null;
    }, 2600);
  }, [answered.length, lang, maxStreak, score, topicShareLabel]);

  // Review list: missed words highlighted first, then correct words
  const sortedReviewItems = useMemo(() => {
    const missed: AnsweredRecord[] = [];
    const correct: AnsweredRecord[] = [];
    for (const rec of answered) {
      if (rec.isCorrect) correct.push(rec);
      else missed.push(rec);
    }
    return [...missed, ...correct];
  }, [answered]);

  const missedCount = useMemo(
    () => answered.filter((r) => !r.isCorrect).length,
    [answered]
  );

  // ---------------------------------------------------------------------------
  // SETUP VIEW
  // ---------------------------------------------------------------------------
  if (phase === 'setup') {
    return (
      <section
        dir={textDir}
        className="rounded-3xl border border-[#E4DCCE] bg-white p-4 sm:p-6 shadow-xs dark:border-[#213840] dark:bg-[#132329]"
      >
        {/* Compact Stats Strip */}
        <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2.5 dark:border-[#213840] dark:bg-[#0F1E24]">
            <div className="text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
              {t('ކުޅުނު', 'Played', lang)}
            </div>
            <div
              dir="ltr"
              className="mt-0.5 text-lg font-bold text-[#142126] dark:text-[#F1F5F9]"
            >
              {stats.played}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2.5 dark:border-[#213840] dark:bg-[#0F1E24]">
            <div className="text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
              {t('އެންމެ މަތި (10)', 'Best Sprint', lang)}
            </div>
            <div
              dir="ltr"
              className="mt-0.5 text-lg font-bold text-[#0D6E6E] dark:text-[#2DD4BF]"
            >
              {stats.bestSprint10}/{SPRINT_COUNT}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2.5 dark:border-[#213840] dark:bg-[#0F1E24]">
            <div className="text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
              {t('60s ބްލިޓްޒް', 'Best Blitz', lang)}
            </div>
            <div
              dir="ltr"
              className="mt-0.5 text-lg font-bold text-[#D95D39] dark:text-[#FB923C]"
            >
              {stats.bestBlitz60}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2.5 dark:border-[#213840] dark:bg-[#0F1E24]">
            <div className="text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
              {t('އެންމެ ދިގު ސްޓްރީކް', 'Best Streak', lang)}
            </div>
            <div
              dir="ltr"
              className="mt-0.5 inline-flex items-center gap-1 text-lg font-bold text-[#142126] dark:text-[#F1F5F9]"
            >
              <Flame className="h-4 w-4 text-[#D95D39] dark:text-[#FB923C]" />
              <span>{stats.bestStreak}</span>
            </div>
          </div>
        </div>

        {/* Topic Selector */}
        <div className="mb-5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wide text-[#52636A] dark:text-[#9BB0B8]">
              {t('މައުޟޫޢު އިޚްތިޔާރުކުރޭ', 'Choose Topic', lang)}
            </h2>
            <span className="text-[11px] font-medium text-[#52636A] dark:text-[#9BB0B8]">
              {t('12 މައުޟޫޢު + ހުރިހާ ބައި', 'All Topics + 12 Themes', lang)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {/* All Topics Mix */}
            <button
              type="button"
              onClick={() => setTopic('all')}
              className={`group flex cursor-pointer items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-start transition ${
                topic === 'all'
                  ? 'border-[#0D6E6E] bg-[#0D6E6E]/10 text-[#0D6E6E] shadow-xs dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                  : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E]/50 hover:bg-[var(--bg-surface-hover)] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]'
              }`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                  topic === 'all'
                    ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                    : 'bg-[#E4DCCE]/70 text-[#52636A] dark:bg-[#213840] dark:text-[#9BB0B8]'
                }`}
              >
                <Shuffle className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold">
                  {t('ހުރިހާ މައުޟޫޢެއް', 'All Topics Mix', lang)}
                </span>
                <span
                  dir="ltr"
                  className="block text-[11px] font-medium text-[#52636A] dark:text-[#9BB0B8]"
                >
                  {totalCategorizedCount.toLocaleString()}
                </span>
              </span>
            </button>

            {/* 12 Maldivian Topics */}
            {CATEGORY_KEYS.map((cat) => {
              const meta = CATEGORY_META[cat];
              const count = gamePools.categoryPools?.[cat]?.length ?? 0;
              const isSelected = topic === cat;
              const topicBest = stats.byTopic?.[cat]?.bestScore;

              return (
                <button
                  key={cat}
                  type="button"
                  disabled={count === 0}
                  onClick={() => setTopic(cat)}
                  className={`group flex cursor-pointer items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-start transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    isSelected
                      ? 'border-[#0D6E6E] bg-[#0D6E6E]/10 text-[#0D6E6E] shadow-xs dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                      : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E]/50 hover:bg-[var(--bg-surface-hover)] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                      isSelected
                        ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : meta.badgeClass
                    }`}
                  >
                    <CategoryIcon category={cat} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold">
                      {formatBiLabel(meta.shortLabel, lang)}
                    </span>
                    <span
                      dir="ltr"
                      className="flex items-center gap-1.5 text-[11px] font-medium text-[#52636A] dark:text-[#9BB0B8]"
                    >
                      <span>{count.toLocaleString()}</span>
                      {topicBest !== undefined && topicBest > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                          <Trophy className="h-2.5 w-2.5" />
                          {topicBest}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mode & Direction Selectors */}
        <div className="mb-5 grid gap-3 sm:grid-cols-2">
          {/* Mode */}
          <div className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-3 dark:border-[#213840] dark:bg-[#0F1E24]">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[#52636A] dark:text-[#9BB0B8]">
              {t('ކުޅޭ މޯޑު', 'Game Mode', lang)}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setMode('sprint10')}
                className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
                  mode === 'sprint10'
                    ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                    : 'border border-[#E4DCCE] bg-white text-[#52636A] hover:text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Zap className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {t('10 ސުވާލު ސްޕްރިންޓް', '10-Question Sprint', lang)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMode('blitz60')}
                className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
                  mode === 'blitz60'
                    ? 'bg-[#D95D39] text-white shadow-xs dark:bg-[#FB923C] dark:text-[#0B161A]'
                    : 'border border-[#E4DCCE] bg-white text-[#52636A] hover:text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <Timer className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {t('60s ބްލިޓްޒް', '60s Blitz', lang)}
                </span>
              </button>
            </div>
          </div>

          {/* Direction */}
          <div className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-3 dark:border-[#213840] dark:bg-[#0F1E24]">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[#52636A] dark:text-[#9BB0B8]">
              {t('ބަހުގެ މިޞްރާބު', 'Quiz Direction', lang)}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  {
                    key: 'dv-en' as const,
                    label: t('ދިވެހި → EN', 'Dhivehi → EN', lang),
                  },
                  {
                    key: 'en-dv' as const,
                    label: t('EN → ދިވެހި', 'EN → Dhivehi', lang),
                  },
                  {
                    key: 'mixed' as const,
                    label: t('މަސްހުނި', 'Mixed', lang),
                  },
                ] satisfies Array<{ key: QuizDirection; label: string }>
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setDirection(opt.key)}
                  className={`cursor-pointer truncate rounded-xl px-2 py-2 text-xs font-bold transition ${
                    direction === opt.key
                      ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                      : 'border border-[#E4DCCE] bg-white text-[#52636A] hover:text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loadError && (
          <div className="mb-4 rounded-2xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300">
            {loadError}
          </div>
        )}

        {/* Primary Start Button */}
        <button
          type="button"
          disabled={isLoading}
          onClick={() => void startQuiz(topic, mode, direction)}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#0D6E6E] px-5 py-3.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#0A5858] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
        >
          {isLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t('ސުވާލުތައް ތައްޔާރުކުރަނީ...', 'Preparing quiz...', lang)}</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current" />
              <span>
                {mode === 'sprint10'
                  ? t(
                      `${topicDisplayLabel} — 10 ސުވާލު ފަށާ`,
                      `Start 10-Question Sprint · ${topicDisplayLabel}`,
                      lang
                    )
                  : t(
                      `${topicDisplayLabel} — 60s ބްލިޓްޒް ފަށާ`,
                      `Start 60s Blitz · ${topicDisplayLabel}`,
                      lang
                    )}
              </span>
            </>
          )}
        </button>
      </section>
    );
  }

  // ---------------------------------------------------------------------------
  // PLAYING VIEW
  // ---------------------------------------------------------------------------
  if (phase === 'playing' && currentQuestion) {
    const isBlitz = activeModeRef.current === 'blitz60';
    const progressPct = isBlitz
      ? Math.max(0, Math.min(100, (timeLeft / BLITZ_SECONDS) * 100))
      : Math.max(
          0,
          Math.min(
            100,
            ((currentIndex + (selectedIndex !== null ? 1 : 0)) /
              Math.max(1, questions.length)) *
              100
          )
        );
    const isLowTime = isBlitz && timeLeft <= 10;
    const catMeta = CATEGORY_META[currentQuestion.topic];

    return (
      <section
        dir={textDir}
        className="rounded-3xl border border-[#E4DCCE] bg-white p-4 sm:p-6 shadow-xs dark:border-[#213840] dark:bg-[#132329]"
      >
        {/* Top Playing Bar */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleQuitToSetup}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#52636A] transition hover:border-[#0D6E6E]/50 hover:text-[#142126] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]"
          >
            <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            <span>{t('ފަހަތަށް', 'Quit', lang)}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2" dir="ltr">
            {/* Progress or Countdown Timer */}
            {isBlitz ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold tabular-nums transition ${
                  isLowTime
                    ? 'animate-pulse bg-rose-500/15 text-rose-700 dark:bg-rose-500/25 dark:text-rose-300'
                    : 'bg-[#D95D39]/12 text-[#B84524] dark:bg-[#FB923C]/15 dark:text-[#FB923C]'
                }`}
              >
                <Timer className="h-3.5 w-3.5" />
                <span>{timeLeft}s</span>
              </span>
            ) : (
              <span className="inline-flex items-center rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1.5 text-xs font-bold tabular-nums text-[#142126] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9]">
                {currentIndex + 1} / {questions.length}
              </span>
            )}

            {/* Live Score */}
            <span className="inline-flex items-center gap-1 rounded-xl bg-[#0D6E6E]/12 px-3 py-1.5 text-xs font-bold tabular-nums text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
              <Trophy className="h-3.5 w-3.5" />
              <span>{score}</span>
            </span>

            {/* Live Streak / Combo Badge */}
            <span
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold tabular-nums transition ${
                streak >= 2
                  ? 'bg-[#D95D39] text-white dark:bg-[#FB923C] dark:text-[#0B161A]'
                  : 'border border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              <span>{streak}x</span>
            </span>
          </div>
        </div>

        {/* Thin Progress / Time Bar */}
        <div
          dir="ltr"
          className="mb-5 h-1.5 w-full overflow-hidden rounded-full bg-[#F2ECE1] dark:bg-[#182C33]"
        >
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isLowTime
                ? 'bg-rose-500 dark:bg-rose-400'
                : isBlitz
                ? 'bg-[#D95D39] dark:bg-[#FB923C]'
                : 'bg-[#0D6E6E] dark:bg-[#2DD4BF]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Prompt Card */}
        <div className="mb-5 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-4 py-6 text-center sm:px-6 sm:py-8 dark:border-[#213840] dark:bg-[#0F1E24]">
          <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
            {catMeta && (
              <span
                className={`thaana-pill inline-flex items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold ${catMeta.badgeClass}`}
              >
                <CategoryIcon category={currentQuestion.topic} className="h-3.5 w-3.5" />
                <span>{formatBiLabel(catMeta.shortLabel, lang)}</span>
              </span>
            )}
            <span className="rounded-full border border-[#E4DCCE] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#52636A] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8]">
              {currentQuestion.direction === 'dv-en'
                ? t('އިނގިރޭސި މާނަ ހޮވާ', 'Pick the English meaning', lang)
                : t('ދިވެހި ލަފުޒު ހޮވާ', 'Pick the Dhivehi word', lang)}
            </span>
          </div>

          {currentQuestion.direction === 'dv-en' ? (
            <div>
              <div
                dir="rtl"
                className="font-display-thaana text-3xl font-bold text-[#142126] sm:text-4xl dark:text-[#F1F5F9]"
              >
                {currentQuestion.entry.headword}
              </div>
              {settings.showRomanization && currentQuestion.entry.romanized && (
                <div
                  dir="ltr"
                  className="mt-1 font-mono text-sm text-[#52636A] dark:text-[#9BB0B8]"
                >
                  /{currentQuestion.entry.romanized}/
                </div>
              )}
            </div>
          ) : (
            <div
              dir="ltr"
              className="mx-auto max-w-xl text-2xl font-bold leading-snug text-[#142126] sm:text-3xl dark:text-[#F1F5F9]"
            >
              {currentQuestion.entry.enGloss}
            </div>
          )}
        </div>

        {/* 4 Choice Buttons */}
        <div className="grid gap-2.5 sm:grid-cols-2">
          {currentQuestion.options.map((option, idx) => {
            const isPicked = selectedIndex === idx;
            const isCorrectOpt = idx === currentQuestion.correctIndex;
            const hasAnswered = selectedIndex !== null;

            let cardClasses =
              'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E] hover:bg-[var(--bg-surface-hover)] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]';

            if (hasAnswered) {
              if (isCorrectOpt) {
                cardClasses =
                  'border-emerald-500 bg-emerald-500/12 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-500/20 dark:text-emerald-200';
              } else if (isPicked) {
                cardClasses =
                  'border-rose-500 bg-rose-500/12 text-rose-900 dark:border-rose-400 dark:bg-rose-500/20 dark:text-rose-200';
              } else {
                cardClasses =
                  'border-[#E4DCCE] bg-[#FAF7F2]/60 text-[#52636A] opacity-50 dark:border-[#213840] dark:bg-[#182C33]/50 dark:text-[#9BB0B8]';
              }
            }

            return (
              <button
                key={option.id}
                type="button"
                disabled={hasAnswered}
                onClick={() => handleSelectOption(idx)}
                className={`flex min-h-[4.25rem] cursor-pointer items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-start transition disabled:cursor-default ${cardClasses}`}
              >
                <div className="min-w-0 flex-1">
                  {currentQuestion.direction === 'dv-en' ? (
                    <div
                      dir="ltr"
                      className="text-sm font-semibold leading-snug sm:text-base"
                    >
                      {option.enGloss}
                    </div>
                  ) : (
                    <div>
                      <div
                        dir="rtl"
                        className="font-display-thaana text-xl font-bold leading-[1.8]"
                      >
                        {option.headword}
                      </div>
                      {settings.showRomanization && option.romanized && (
                        <div
                          dir="ltr"
                          className="font-mono text-xs text-[#52636A] dark:text-[#9BB0B8]"
                        >
                          /{option.romanized}/
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {hasAnswered && isCorrectOpt && (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  {hasAnswered && isPicked && !isCorrectOpt && (
                    <XCircle className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                  )}
                  <kbd
                    dir="ltr"
                    className="hidden sm:inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#E4DCCE] bg-white/90 font-mono text-[11px] font-semibold text-[#52636A] dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#9BB0B8]"
                  >
                    {idx + 1}
                  </kbd>
                </div>
              </button>
            );
          })}
        </div>

        {/* Desktop-only Keyboard Hint */}
        <p className="mt-3 hidden text-center text-[11px] font-medium text-[#52636A] sm:block dark:text-[#9BB0B8]">
          {t(
            'ކީބޯޑު: ޖަވާބު ނެގުމަށް 1–4 ފިތާލާ',
            'Keyboard: Press 1–4 to pick an answer',
            lang
          )}
        </p>
      </section>
    );
  }

  // ---------------------------------------------------------------------------
  // POST-QUIZ REVIEW VIEW
  // ---------------------------------------------------------------------------
  const totalAnswered = answered.length;
  const accuracyPct =
    totalAnswered > 0 ? Math.round((score / totalAnswered) * 100) : 0;

  return (
    <section
      dir={textDir}
      className="space-y-4 rounded-3xl border border-[#E4DCCE] bg-white p-4 sm:p-6 shadow-xs dark:border-[#213840] dark:bg-[#132329]"
    >
      {/* Score Summary Card */}
      <div className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-4 text-center sm:p-6 dark:border-[#213840] dark:bg-[#0F1E24]">
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[#0D6E6E]/12 px-3 py-1 text-xs font-bold text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
          <Sparkles className="h-3.5 w-3.5" />
          <span>
            {topicDisplayLabel} ·{' '}
            {activeModeRef.current === 'sprint10'
              ? t('10 ސުވާލު ސްޕްރިންޓް', '10-Question Sprint', lang)
              : t('60s ބްލިޓްޒް', '60s Blitz', lang)}
          </span>
        </div>

        <h2 className="font-display-thaana text-xl font-bold text-[#142126] sm:text-2xl dark:text-[#F1F5F9]">
          {accuracyPct >= 80
            ? t('ވަރަށް މޮޅު!', 'Outstanding Run!', lang)
            : accuracyPct >= 50
            ? t('ރަނގަޅު މަސައްކަތެއް!', 'Solid Round!', lang)
            : t('އިތުރަށް ތަމްރީނުކޮށްލާ!', 'Keep Practicing!', lang)}
        </h2>

        <div
          dir="ltr"
          className="mx-auto mt-4 grid max-w-md grid-cols-3 gap-2"
        >
          <div className="rounded-2xl border border-[#E4DCCE] bg-white px-3 py-2.5 dark:border-[#213840] dark:bg-[#132329]">
            <div className="text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
              {t('ސްކޯ', 'Score', lang)}
            </div>
            <div className="mt-0.5 text-xl font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
              {score}/{totalAnswered}
            </div>
          </div>
          <div className="rounded-2xl border border-[#E4DCCE] bg-white px-3 py-2.5 dark:border-[#213840] dark:bg-[#132329]">
            <div className="text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
              {t('ޞައްޙަކަން', 'Accuracy', lang)}
            </div>
            <div className="mt-0.5 text-xl font-bold text-[#142126] dark:text-[#F1F5F9]">
              {accuracyPct}%
            </div>
          </div>
          <div className="rounded-2xl border border-[#E4DCCE] bg-white px-3 py-2.5 dark:border-[#213840] dark:bg-[#132329]">
            <div className="text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
              {t('މެކްސް ސްޓްރީކް', 'Max Streak', lang)}
            </div>
            <div className="mt-0.5 inline-flex items-center justify-center gap-1 text-xl font-bold text-[#D95D39] dark:text-[#FB923C]">
              <Flame className="h-4 w-4" />
              <span>{maxStreak}</span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => void startQuiz(topic, mode, direction)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#D95D39] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#B84524] dark:bg-[#FB923C] dark:text-[#0B161A] dark:hover:bg-[#F97316]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t('އަލުން ކުޅޭ', 'Play Again', lang)}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0A5858] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>{t('ނަތީޖާ ޝެއަރކުރޭ', 'Share Result', lang)}</span>
          </button>

          <button
            type="button"
            onClick={handleQuitToSetup}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-white px-4 py-2 text-xs font-bold text-[#142126] transition hover:border-[#0D6E6E]/50 dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{t('މައުޟޫޢު ބަދަލުކުރޭ', 'Change Topic', lang)}</span>
          </button>
        </div>

        {shareMsg && (
          <p className="mt-2.5 text-xs font-semibold text-[#0D6E6E] dark:text-[#2DD4BF]">
            {shareMsg}
          </p>
        )}
      </div>

      {/* Answered Words Review List (missed highlighted first) */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
            {t('ޖަވާބުދިން ލަފުޒުތައް', 'Answered Words Review', lang)}
          </h3>
          <div className="flex items-center gap-2 text-xs font-semibold">
            {missedCount > 0 && (
              <span className="rounded-full bg-rose-500/12 px-2.5 py-0.5 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                {missedCount} {t('ނުބައިވި', 'Missed', lang)}
              </span>
            )}
            <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
              {score} {t('ރަނގަޅު', 'Correct', lang)}
            </span>
          </div>
        </div>

        {sortedReviewItems.length === 0 ? (
          <div className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-4 py-6 text-center text-xs font-medium text-[#52636A] dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#9BB0B8]">
            {t(
              'ވަގުތު ހަމަވިއިރު އެއްވެސް ސުވާލަކަށް ޖަވާބުދެވިފައެއް ނެތް.',
              'No questions were answered before time ran out.',
              lang
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {sortedReviewItems.map((item) => {
              const entry = item.question.entry;
              const pickedOption = item.question.options[item.selectedIndex];
              const isBookmarked = bookmarkSet.has(entry.id);
              const isInSrs = srsSet.has(entry.id);

              return (
                <div
                  key={item.question.id}
                  className={`flex flex-col gap-3 rounded-2xl border p-3.5 sm:flex-row sm:items-center sm:justify-between ${
                    item.isCorrect
                      ? 'border-[#E4DCCE] bg-[#FAF7F2] dark:border-[#213840] dark:bg-[#0F1E24]'
                      : 'border-rose-300 bg-rose-50/70 dark:border-rose-500/35 dark:bg-rose-950/20'
                  }`}
                >
                  {/* Word Details */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.isCorrect ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      )}
                      <button
                        type="button"
                        dir="rtl"
                        onClick={() => onInspectId(entry.id)}
                        className="font-display-thaana cursor-pointer text-lg font-bold text-[#142126] hover:text-[#0D6E6E] hover:underline dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]"
                      >
                        {entry.headword}
                      </button>
                      {settings.showRomanization && entry.romanized && (
                        <span
                          dir="ltr"
                          className="font-mono text-xs text-[#52636A] dark:text-[#9BB0B8]"
                        >
                          /{entry.romanized}/
                        </span>
                      )}
                      {!item.isCorrect && (
                        <span className="rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">
                          {t('ނުބައިވި', 'Missed', lang)}
                        </span>
                      )}
                    </div>

                    {entry.enGloss && (
                      <div
                        dir="ltr"
                        className="mt-0.5 text-sm font-semibold text-[#142126] dark:text-[#F1F5F9]"
                      >
                        {entry.enGloss}
                      </div>
                    )}

                    {!item.isCorrect && pickedOption && (
                      <div className="mt-1 text-xs text-rose-700 dark:text-rose-300">
                        {t('ނެންގެވި ޖަވާބު:', 'Your pick:', lang)}{' '}
                        {item.question.direction === 'dv-en' ? (
                          <span dir="ltr" className="font-medium line-through">
                            {pickedOption.enGloss}
                          </span>
                        ) : (
                          <span dir="rtl" className="font-semibold line-through">
                            {pickedOption.headword}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 1-Tap Action Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(entry.id)}
                      aria-pressed={isBookmarked}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                        isBookmarked
                          ? 'border-amber-400/70 bg-amber-400/15 text-amber-800 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300'
                          : 'border-[#E4DCCE] bg-white text-[#52636A] hover:border-amber-400/60 hover:text-amber-700 dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:text-amber-300'
                      }`}
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          isBookmarked ? 'fill-current' : ''
                        }`}
                      />
                      <span>
                        {isBookmarked
                          ? t('ބުކްމާކް', 'Saved', lang)
                          : t('ބުކްމާކް', 'Bookmark', lang)}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isInSrs}
                      onClick={() => onAddToSrs(entry.id)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-default ${
                        isInSrs
                          ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'border-[#E4DCCE] bg-white text-[#0D6E6E] hover:border-[#0D6E6E] hover:bg-[#0D6E6E]/8 dark:border-[#213840] dark:bg-[#132329] dark:text-[#2DD4BF] dark:hover:border-[#2DD4BF] dark:hover:bg-[#2DD4BF]/15'
                      }`}
                    >
                      {isInSrs ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Brain className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isInSrs
                          ? t('FSRS ގައި', 'In FSRS', lang)
                          : t('FSRS އަށް ލާ', 'Study in FSRS', lang)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onInspectId(entry.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#E4DCCE] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:text-[#2DD4BF]"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>{t('ބަލާ', 'Inspect', lang)}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

export default TopicQuizGame;
