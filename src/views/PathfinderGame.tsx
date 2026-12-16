import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Loader2,
  RotateCcw,
  Route,
  Search,
  Share2,
  Sparkles,
  Trophy,
  Undo2,
  X,
} from 'lucide-react';
import type { DictionaryEntry, UserSettings } from '../types/dictionary.ts';
import type { GameStats } from '../storage/db.ts';
import {
  DEFAULT_GAME_STATS,
  getMetaValue,
  setMetaValue,
} from '../storage/db.ts';
import {
  buildPathfinderShareText,
  type PathfinderPuzzle,
  type PathfinderRecord,
  type PathfinderStepInfo,
} from '../lib/pathfinder.ts';
import { getMaleDateKey, getPreviousDateKey } from '../lib/date.ts';
import { getUiDirection, t } from '../lib/labels.ts';
import { triggerHaptic } from '../lib/native.ts';
import { hasThaana, latinToThaanaPhonetic } from '../lib/thaana.ts';
import { MetadataBadges } from '../components/MetadataBadges.tsx';

export interface PathfinderGameProps {
  settings: UserSettings;
  getPathfinderPuzzle: (options: {
    dateKey: string;
    practice: boolean;
    seed?: number;
  }) => Promise<PathfinderPuzzle | null>;
  getPathfinderStep: (
    currentId: number,
    targetId: number
  ) => Promise<PathfinderStepInfo | null>;
  getEntries: (ids: number[]) => Promise<DictionaryEntry[]>;
  onInspectId: (entryId: number) => void;
}

type PathfinderStatus = 'playing' | 'won' | 'gave_up';

export function PathfinderGame({
  settings,
  getPathfinderPuzzle,
  getPathfinderStep,
  getEntries,
  onInspectId,
}: PathfinderGameProps) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);
  const isRtl = textDir === 'rtl';
  const dateKey = getMaleDateKey();

  const [isPractice, setIsPractice] = useState(false);
  const [practiceNonce, setPracticeNonce] = useState(0);
  const [loadingPuzzle, setLoadingPuzzle] = useState(true);
  const [loadingStep, setLoadingStep] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const [puzzle, setPuzzle] = useState<PathfinderPuzzle | null>(null);
  const [pathIds, setPathIds] = useState<number[]>([]);
  const [status, setStatus] = useState<PathfinderStatus>('playing');
  const [stepInfo, setStepInfo] = useState<PathfinderStepInfo | null>(null);
  const [entryMap, setEntryMap] = useState<Record<number, DictionaryEntry>>({});
  const [stats, setStats] = useState<GameStats>(DEFAULT_GAME_STATS);

  const [showTargetGloss, setShowTargetGloss] = useState(false);
  const [warmthRevealed, setWarmthRevealed] = useState(false);
  const [neighborFilter, setNeighborFilter] = useState('');
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  const loadSeqRef = useRef(0);
  const stepSeqRef = useRef(0);

  const mergeEntries = useCallback((items: DictionaryEntry[]) => {
    if (!items.length) return;
    setEntryMap((prev) => {
      const next = { ...prev };
      for (const item of items) {
        if (item) next[item.id] = item;
      }
      return next;
    });
  }, []);

  const updatePathfinderStats = useCallback(
    async (won: boolean, practiceMode: boolean) => {
      if (practiceMode) return;
      const prev =
        (await getMetaValue<GameStats>('pathfinder_stats')) ?? {
          ...DEFAULT_GAME_STATS,
        };
      if (prev.lastPlayedDate === dateKey) return;

      const prevDay = getPreviousDateKey(dateKey);
      const nextStreak = won
        ? prev.lastPlayedDate === prevDay
          ? prev.currentStreak + 1
          : 1
        : 0;

      const updated: GameStats = {
        played: prev.played + 1,
        won: prev.won + (won ? 1 : 0),
        currentStreak: nextStreak,
        maxStreak: Math.max(prev.maxStreak, nextStreak),
        lastPlayedDate: dateKey,
      };

      await setMetaValue('pathfinder_stats', updated);
      setStats(updated);
    },
    [dateKey]
  );

  const persistDailyRecord = useCallback(
    async (
      activePuzzle: PathfinderPuzzle,
      nextPathIds: number[],
      nextStatus: PathfinderStatus,
      practiceMode: boolean
    ) => {
      if (practiceMode) return;
      const record: PathfinderRecord = {
        dateKey,
        startId: activePuzzle.startId,
        targetId: activePuzzle.targetId,
        par: activePuzzle.par,
        pathIds: nextPathIds,
        status: nextStatus,
      };
      await setMetaValue(`daily_game_pathfinder_${dateKey}`, record);
    },
    [dateKey]
  );

  const loadPuzzle = useCallback(
    async (practiceMode: boolean, seed?: number) => {
      const seq = ++loadSeqRef.current;
      setLoadingPuzzle(true);
      setLoadFailed(false);
      setShareMsg(null);
      setShowTargetGloss(false);
      setWarmthRevealed(false);
      setNeighborFilter('');

      try {
        const [savedStats, generated] = await Promise.all([
          getMetaValue<GameStats>('pathfinder_stats'),
          getPathfinderPuzzle({
            dateKey,
            practice: practiceMode,
            seed: practiceMode ? seed : undefined,
          }),
        ]);

        if (seq !== loadSeqRef.current) return;
        if (savedStats) setStats(savedStats);

        if (!generated) {
          setPuzzle(null);
          setStepInfo(null);
          setPathIds([]);
          setLoadFailed(true);
          setLoadingPuzzle(false);
          return;
        }

        let restoredPathIds: number[] = [generated.startId];
        let restoredStatus: PathfinderStatus = 'playing';

        if (!practiceMode) {
          const savedRecord = await getMetaValue<PathfinderRecord>(
            `daily_game_pathfinder_${dateKey}`
          );
          if (seq !== loadSeqRef.current) return;
          if (
            savedRecord &&
            savedRecord.startId === generated.startId &&
            savedRecord.targetId === generated.targetId &&
            Array.isArray(savedRecord.pathIds) &&
            savedRecord.pathIds.length > 0
          ) {
            restoredPathIds = savedRecord.pathIds;
            restoredStatus = savedRecord.status;
          }
        }

        const currentId = restoredPathIds[restoredPathIds.length - 1];
        const neededIds = Array.from(
          new Set([
            generated.startId,
            generated.targetId,
            ...restoredPathIds,
            ...generated.optimalPathIds,
          ])
        );

        const [loadedEntries, initialStep] = await Promise.all([
          getEntries(neededIds),
          restoredStatus === 'playing'
            ? getPathfinderStep(currentId, generated.targetId)
            : Promise.resolve(null),
        ]);

        if (seq !== loadSeqRef.current) return;

        const nextMap: Record<number, DictionaryEntry> = {};
        for (const e of loadedEntries) {
          if (e) nextMap[e.id] = e;
        }
        if (initialStep) {
          nextMap[initialStep.entry.id] = initialStep.entry;
          for (const n of initialStep.neighborEntries) {
            if (n) nextMap[n.id] = n;
          }
        }

        setEntryMap(nextMap);
        setPuzzle(generated);
        setPathIds(restoredPathIds);
        setStatus(restoredStatus);
        setStepInfo(initialStep);
        setLoadingPuzzle(false);
      } catch {
        if (seq !== loadSeqRef.current) return;
        setLoadFailed(true);
        setLoadingPuzzle(false);
      }
    },
    [dateKey, getEntries, getPathfinderPuzzle, getPathfinderStep]
  );

  useEffect(() => {
    const seed = isPractice ? Date.now() + practiceNonce * 9973 : undefined;
    void loadPuzzle(isPractice, seed);
  }, [isPractice, practiceNonce, loadPuzzle]);

  const navigateToStep = useCallback(
    async (nextPathIds: number[], targetId: number, activePuzzle: PathfinderPuzzle) => {
      const nextCurrentId = nextPathIds[nextPathIds.length - 1];
      const seq = ++stepSeqRef.current;

      setPathIds(nextPathIds);
      setWarmthRevealed(false);
      setNeighborFilter('');

      if (nextCurrentId === targetId) {
        void triggerHaptic('success');
        setStatus('won');
        setLoadingStep(false);
        await persistDailyRecord(activePuzzle, nextPathIds, 'won', isPractice);
        await updatePathfinderStats(true, isPractice);
        return;
      }

      void triggerHaptic('light');
      setLoadingStep(true);
      try {
        const nextStep = await getPathfinderStep(nextCurrentId, targetId);
        if (seq !== stepSeqRef.current) return;
        if (nextStep) {
          setStepInfo(nextStep);
          mergeEntries([nextStep.entry, ...nextStep.neighborEntries]);
        }
        await persistDailyRecord(activePuzzle, nextPathIds, 'playing', isPractice);
      } finally {
        if (seq === stepSeqRef.current) {
          setLoadingStep(false);
        }
      }
    },
    [
      getPathfinderStep,
      isPractice,
      mergeEntries,
      persistDailyRecord,
      updatePathfinderStats,
    ]
  );

  const handleNeighborClick = useCallback(
    (neighbor: DictionaryEntry) => {
      if (!puzzle || status !== 'playing' || loadingStep) return;
      mergeEntries([neighbor]);
      const nextPathIds = [...pathIds, neighbor.id];
      void navigateToStep(nextPathIds, puzzle.targetId, puzzle);
    },
    [loadingStep, mergeEntries, navigateToStep, pathIds, puzzle, status]
  );

  const handleJumpBackToIndex = useCallback(
    (idx: number) => {
      if (!puzzle) return;
      if (status !== 'playing') {
        const entryId = pathIds[idx];
        if (entryId !== undefined) onInspectId(entryId);
        return;
      }
      if (loadingStep || idx < 0 || idx >= pathIds.length - 1) return;
      const truncated = pathIds.slice(0, idx + 1);
      void navigateToStep(truncated, puzzle.targetId, puzzle);
    },
    [loadingStep, navigateToStep, onInspectId, pathIds, puzzle, status]
  );

  const handleBacktrack = useCallback(() => {
    if (!puzzle || status !== 'playing' || loadingStep || pathIds.length <= 1) return;
    const truncated = pathIds.slice(0, -1);
    void navigateToStep(truncated, puzzle.targetId, puzzle);
  }, [loadingStep, navigateToStep, pathIds, puzzle, status]);

  const handleGiveUp = useCallback(async () => {
    if (!puzzle || status !== 'playing') return;
    void triggerHaptic('warning');
    setStatus('gave_up');
    setWarmthRevealed(false);
    await persistDailyRecord(puzzle, pathIds, 'gave_up', isPractice);
    await updatePathfinderStats(false, isPractice);
  }, [isPractice, pathIds, persistDailyRecord, puzzle, status, updatePathfinderStats]);

  const handleNewPractice = useCallback(() => {
    if (isPractice) {
      setPracticeNonce((n) => n + 1);
    } else {
      setIsPractice(true);
    }
  }, [isPractice]);

  const handleShare = useCallback(async () => {
    if (!puzzle) return;
    const hops = Math.max(0, pathIds.length - 1);
    const shareText = buildPathfinderShareText(
      dateKey,
      hops,
      puzzle.par,
      status === 'won',
      isPractice
    );
    try {
      await navigator.clipboard.writeText(shareText);
      setShareMsg(t('ނަތީޖާ ކޮޕީވެއްޖެ!', 'Result copied to clipboard!', lang));
      setTimeout(() => setShareMsg(null), 2500);
    } catch {
      setShareMsg(shareText);
    }
  }, [dateKey, isPractice, lang, pathIds.length, puzzle, status]);

  const hops = Math.max(0, pathIds.length - 1);
  const visitedSet = useMemo(() => new Set(pathIds), [pathIds]);

  const startEntry = puzzle ? entryMap[puzzle.startId] ?? null : null;
  const targetEntry = puzzle ? entryMap[puzzle.targetId] ?? null : null;
  const currentEntry = stepInfo?.entry ?? (pathIds.length ? entryMap[pathIds[pathIds.length - 1]] ?? null : null);

  const filteredNeighbors = useMemo(() => {
    const list = stepInfo?.neighborEntries ?? [];
    const q = neighborFilter.trim();
    if (!q) return list;

    const qLower = q.toLowerCase();
    const isTh = hasThaana(q);
    const phoneticTh = isTh ? q : latinToThaanaPhonetic(q);

    return list.filter((n) => {
      if (n.headword.includes(q)) return true;
      if (phoneticTh && n.headword.includes(phoneticTh)) return true;
      if (n.romanized.toLowerCase().includes(qLower)) return true;
      if (n.enGloss && n.enGloss.toLowerCase().includes(qLower)) return true;
      return false;
    });
  }, [neighborFilter, stepInfo?.neighborEntries]);

  const warmthLabel = useMemo(() => {
    if (!stepInfo) return null;
    const d = stepInfo.distanceToTarget;
    if (d === null) {
      return {
        tone: 'cold' as const,
        text: t('8 ފިޔަވަޅަށްވުރެ ދުރުގައި', 'More than 8 hops away', lang),
      };
    }
    if (d === 1) {
      return {
        tone: 'hot' as const,
        text: t('1 ފިޔަވަޅު! ލަނޑުދަނޑި މިތާނގައި އެބައޮތް!', '1 hop away — target is right here!', lang),
      };
    }
    if (d === 2) {
      return {
        tone: 'warm' as const,
        text: t('2 ފިޔަވަޅު ދުރުގައި!', '2 hops away!', lang),
      };
    }
    return {
      tone: 'cool' as const,
      text:
        lang === 'en'
          ? `${d} hops away`
          : `${d} ފިޔަވަޅު ދުރުގައި`,
    };
  }, [lang, stepInfo]);

  const DirArrow = isRtl ? ArrowLeft : ArrowRight;
  const TrailChevron = isRtl ? ChevronLeft : ChevronRight;

  return (
    <section className="rounded-3xl border border-[#E4DCCE] bg-white p-4 sm:p-6 shadow-xs dark:border-[#213840] dark:bg-[#132329]">
      {/* Top Bar: Stats + Daily / Practice Controls */}
      <div
        dir={textDir}
        className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div className="flex items-center gap-2 font-semibold text-[#142126] dark:text-[#F1F5F9]">
          <Trophy className="h-4 w-4 shrink-0 text-amber-500" />
          <span>
            {t('ކުޅުނު:', 'Played:', lang)} {stats.played} ·{' '}
            {t('މޮޅުވި:', 'Won:', lang)} {stats.won} ·{' '}
            {t('ސްޓްރީކް:', 'Streak:', lang)} {stats.currentStreak}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPractice((v) => !v)}
            className={`cursor-pointer rounded-xl border px-3 py-1.5 font-semibold transition ${
              isPractice
                ? 'border-[#D95D39] bg-[#D95D39]/12 text-[#B84524] dark:border-[#FB923C] dark:text-[#FB923C]'
                : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
            }`}
          >
            {isPractice
              ? t('ދުވަހުގެ ޕަޒަލްއަށް ދޭ', 'Back to Daily', lang)
              : t('ތަމްރީނު މޯޑު', 'Practice Mode', lang)}
          </button>

          {isPractice && (
            <button
              type="button"
              onClick={() => setPracticeNonce((n) => n + 1)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1.5 font-semibold text-[#142126] transition hover:border-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('އައު ޕަޒަލްއެއް', 'New Puzzle', lang)}</span>
            </button>
          )}
        </div>
      </div>

      {/* Loading State */}
      {loadingPuzzle && (
        <div
          dir={textDir}
          className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-4 py-12 text-center dark:border-[#213840] dark:bg-[#0F1E24]"
        >
          <Loader2 className="h-6 w-6 animate-spin text-[#0D6E6E] dark:text-[#2DD4BF]" />
          <p className="text-sm font-medium text-[#52636A] dark:text-[#9BB0B8]">
            {t(
              'ރަދީފު ގުޅުންތައް ތައްޔާރުކުރަނީ...',
              'Mapping Radheef word connections...',
              lang
            )}
          </p>
        </div>
      )}

      {/* Unavailable / Retry State */}
      {!loadingPuzzle && (loadFailed || !puzzle) && (
        <div
          dir={textDir}
          className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-4 py-10 text-center dark:border-[#213840] dark:bg-[#0F1E24]"
        >
          <Compass className="h-7 w-7 text-[#D95D39] dark:text-[#FB923C]" />
          <p className="text-sm font-semibold text-[#142126] dark:text-[#F1F5F9]">
            {t(
              'ޕާތުފައިންޑަރ ޕަޒަލް ލޯޑެއް ނުކުރެވުނު',
              'Could not load a Pathfinder puzzle right now.',
              lang
            )}
          </p>
          <button
            type="button"
            onClick={() => void loadPuzzle(isPractice, Date.now())}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-semibold text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t('އަލުން މަސައްކަތްކުރޭ', 'Try Again', lang)}</span>
          </button>
        </div>
      )}

      {/* Active Puzzle UI */}
      {!loadingPuzzle && puzzle && (
        <div className="space-y-4">
          {/* Mission Header: Start -> Target, Hops/Par pill, Warmth Hint */}
          <div className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-3.5 sm:p-4 dark:border-[#213840] dark:bg-[#0F1E24]">
            <div
              dir={textDir}
              className="mb-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                <Route className="h-4 w-4 shrink-0" />
                <span>
                  {t('މިޝަން: ލަނޑުދަނޑިއަށް ވާޞިލުވޭ', 'Mission: Reach the Target Word', lang)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  dir={textDir}
                  className="thaana-pill inline-flex items-center gap-1.5 rounded-full bg-[#0D6E6E]/12 px-3 text-xs font-bold text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]"
                >
                  <span>
                    {t('ފިޔަވަޅު:', 'Hops:', lang)} {hops}
                  </span>
                  <span className="opacity-50">·</span>
                  <span>
                    {t('ޕާރ:', 'Par:', lang)} {puzzle.par}
                  </span>
                </span>

                {status === 'playing' && (
                  <button
                    type="button"
                    onClick={() => {
                      void triggerHaptic('light');
                      setWarmthRevealed(true);
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                      warmthRevealed
                        ? 'border-[#D95D39]/50 bg-[#D95D39]/12 text-[#B84524] dark:border-[#FB923C]/50 dark:bg-[#FB923C]/15 dark:text-[#FB923C]'
                        : 'border-[#E4DCCE] bg-white text-[#52636A] hover:border-[#D95D39] hover:text-[#B84524] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:border-[#FB923C] dark:hover:text-[#FB923C]'
                    }`}
                  >
                    <Flame className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {warmthRevealed && warmthLabel
                        ? warmthLabel.text
                        : t('ކައިރިމިން ބަލާ', 'Warmth Hint', lang)}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Start -> Target Cards */}
            <div
              dir={textDir}
              className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-3"
            >
              {/* Start Word */}
              <div className="min-w-0 rounded-2xl border border-[#E4DCCE] bg-white p-2.5 sm:p-3 dark:border-[#213840] dark:bg-[#132329]">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#52636A] dark:text-[#9BB0B8]">
                  {t('ފެށޭ ލަފުޒު', 'Start', lang)}
                </div>
                <div
                  dir="rtl"
                  className="font-display-thaana truncate text-lg sm:text-xl font-bold text-[#142126] dark:text-[#F1F5F9]"
                >
                  {startEntry?.headword ?? `#${puzzle.startId}`}
                </div>
                {settings.showRomanization && startEntry?.romanized && (
                  <div
                    dir="ltr"
                    className="truncate font-mono text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    /{startEntry.romanized}/
                  </div>
                )}
              </div>

              {/* Arrow */}
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0D6E6E]/10 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
                <DirArrow className="h-4 w-4" />
              </div>

              {/* Target Word */}
              <div className="min-w-0 rounded-2xl border-2 border-[#D95D39]/55 bg-white p-2.5 sm:p-3 dark:border-[#FB923C]/55 dark:bg-[#132329]">
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-[#B84524] dark:text-[#FB923C]">
                    <Flag className="h-3 w-3 shrink-0" />
                    <span>{t('ލަނޑުދަނޑި', 'Target', lang)}</span>
                  </span>
                  {targetEntry?.enGloss && (
                    <button
                      type="button"
                      onClick={() => setShowTargetGloss((v) => !v)}
                      title={t('އިނގިރޭސި މާނަ ހިންޓް', 'Toggle English gloss hint', lang)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-1.5 py-0.5 text-[10px] font-semibold text-[#0D6E6E] hover:bg-[#0D6E6E]/10 dark:text-[#2DD4BF] dark:hover:bg-[#2DD4BF]/10"
                    >
                      {showTargetGloss ? (
                        <EyeOff className="h-3 w-3" />
                      ) : (
                        <Eye className="h-3 w-3" />
                      )}
                      <span className="hidden sm:inline">
                        {showTargetGloss
                          ? t('ފޮރުވާ', 'Hide', lang)
                          : t('މާނަ', 'Hint', lang)}
                      </span>
                    </button>
                  )}
                </div>
                <div
                  dir="rtl"
                  className="font-display-thaana truncate text-lg sm:text-xl font-bold text-[#B84524] dark:text-[#FB923C]"
                >
                  {targetEntry?.headword ?? `#${puzzle.targetId}`}
                </div>
                {settings.showRomanization && targetEntry?.romanized && (
                  <div
                    dir="ltr"
                    className="truncate font-mono text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    /{targetEntry.romanized}/
                  </div>
                )}
                {showTargetGloss && targetEntry?.enGloss && (
                  <div
                    dir="ltr"
                    className="mt-1 truncate rounded-md bg-[#FAF7F2] px-1.5 py-0.5 text-[11px] font-medium text-[#0D6E6E] dark:bg-[#0F1E24] dark:text-[#2DD4BF]"
                  >
                    {targetEntry.enGloss}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Interactive Breadcrumb Trail */}
          <div
            dir={textDir}
            className="rounded-2xl border border-[#E4DCCE]/80 bg-[#FAF7F2]/70 px-3 py-2.5 dark:border-[#213840] dark:bg-[#0F1E24]/70"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
                {status === 'playing'
                  ? t(
                      'ތިބާގެ މަގު (ކުރީގެ ލަފުޒަކަށް ފިތައިގެން ފަހަތަށް ޖެހިލެވޭނެ)',
                      'Your Trail (tap an earlier word to jump back)',
                      lang
                    )
                  : t(
                      'ތިބާގެ މަގު (ލަފުޒަކަށް ފިތައިގެން މާނަ ބަލާ)',
                      'Your Trail (tap any word to inspect)',
                      lang
                    )}
              </span>

              {status === 'playing' && pathIds.length > 1 && (
                <button
                  type="button"
                  disabled={loadingStep}
                  onClick={handleBacktrack}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#E4DCCE] bg-white px-2 py-1 text-[11px] font-semibold text-[#142126] transition hover:border-[#0D6E6E] disabled:opacity-50 dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]"
                >
                  <Undo2 className="h-3 w-3" />
                  <span>{t('ފަހަތަށް', 'Backtrack', lang)}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {pathIds.map((id, idx) => {
                const e = entryMap[id];
                const isLast = idx === pathIds.length - 1;
                const isTarget = id === puzzle.targetId;
                const canClick =
                  status !== 'playing' || (!isLast && !loadingStep);
                return (
                  <div
                    key={`${id}-${idx}`}
                    className="inline-flex items-center gap-1"
                  >
                    {idx > 0 && (
                      <TrailChevron className="h-3.5 w-3.5 shrink-0 text-[#52636A]/60 dark:text-[#9BB0B8]/60" />
                    )}
                    <button
                      type="button"
                      disabled={!canClick}
                      onClick={() => handleJumpBackToIndex(idx)}
                      className={`thaana-pill inline-flex items-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition ${
                        isTarget
                          ? 'border-emerald-600/40 bg-emerald-600/12 text-emerald-800 dark:border-emerald-400/40 dark:bg-emerald-400/15 dark:text-emerald-300'
                          : isLast
                          ? 'border-[#0D6E6E] bg-[#0D6E6E] text-white dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                          : 'cursor-pointer border-[#E4DCCE] bg-white text-[#142126] hover:border-[#0D6E6E] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]'
                      }`}
                    >
                      <span dir="rtl">{e?.headword ?? `#${id}`}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Playing Mode: Current Word Explorer + Connected Radheef Words */}
          {status === 'playing' && currentEntry && (
            <div className="space-y-4">
              {/* Current Word Explorer Card */}
              <div className="rounded-2xl border border-[#E4DCCE] bg-white p-3.5 sm:p-4 dark:border-[#213840] dark:bg-[#132329]">
                <div
                  dir={textDir}
                  className="flex flex-wrap items-start justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#0D6E6E] dark:text-[#2DD4BF]">
                      {t('މިހާރު ހުރި ލަފުޒު', 'Current Word', lang)}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
                      <h2
                        dir="rtl"
                        className="font-display-thaana text-2xl sm:text-3xl font-bold text-[#142126] dark:text-[#F1F5F9]"
                      >
                        {currentEntry.headword}
                      </h2>
                      {settings.showRomanization && currentEntry.romanized && (
                        <span
                          dir="ltr"
                          className="font-mono text-xs sm:text-sm text-[#52636A] dark:text-[#9BB0B8]"
                        >
                          /{currentEntry.romanized}/
                        </span>
                      )}
                    </div>
                    {settings.showEnglish && currentEntry.enGloss && (
                      <p
                        dir="ltr"
                        className="mt-1 text-xs sm:text-sm font-medium text-[#0D6E6E] dark:text-[#2DD4BF]"
                      >
                        {currentEntry.enGloss}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onInspectId(currentEntry.id)}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-semibold text-[#52636A] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF] dark:hover:text-[#2DD4BF]"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>{t('ބަސްފޮތުން ބަލާ', 'Inspect', lang)}</span>
                  </button>
                </div>

                <div className="mt-2.5">
                  <MetadataBadges entry={currentEntry} lang={lang} compact />
                </div>

                {/* First 2 Radheef senses */}
                {currentEntry.senses.length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    {currentEntry.senses.slice(0, 2).map((sense, idx) => (
                      <div
                        key={idx}
                        dir="rtl"
                        className="flex items-start gap-2 rounded-xl border border-[#E4DCCE]/70 bg-[#FAF7F2]/70 px-3 py-2 text-xs sm:text-sm text-[#142126] dark:border-[#213840] dark:bg-[#0F1E24]/70 dark:text-[#F1F5F9]"
                      >
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0D6E6E]/15 text-[11px] font-bold text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
                          {idx + 1}
                        </span>
                        <span className="thaana-reading">{sense}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Connected Radheef Words Grid */}
              <div className="space-y-3">
                <div
                  dir={textDir}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs sm:text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
                      {t('ގުޅިފައިވާ ރަދީފު ލަފުޒުތައް', 'Connected Radheef Words', lang)}
                    </h3>
                    <span className="rounded-full bg-[#F2ECE1] px-2 py-0.5 text-[11px] font-semibold text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]">
                      {filteredNeighbors.length}
                      {neighborFilter.trim() && stepInfo
                        ? ` / ${stepInfo.neighborEntries.length}`
                        : ''}
                    </span>
                  </div>

                  {/* Quick filter input */}
                  {(stepInfo?.neighborEntries.length ?? 0) > 6 && (
                    <div className="flex w-full sm:w-56 items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1 focus-within:border-[#0D6E6E] dark:border-[#213840] dark:bg-[#0B161A] dark:focus-within:border-[#2DD4BF]">
                      <Search className="h-3.5 w-3.5 shrink-0 text-[#52636A] dark:text-[#9BB0B8]" />
                      <input
                        type="text"
                        dir="auto"
                        value={neighborFilter}
                        onChange={(e) => setNeighborFilter(e.target.value)}
                        placeholder={t('ލަފުޒު ފިލްޓަރކުރޭ...', 'Filter words...', lang)}
                        className="min-w-0 flex-1 bg-transparent text-xs text-[#142126] placeholder:text-[#52636A] focus:outline-none dark:text-[#F1F5F9] dark:placeholder:text-[#9BB0B8]"
                      />
                      {neighborFilter && (
                        <button
                          type="button"
                          onClick={() => setNeighborFilter('')}
                          aria-label="Clear filter"
                          className="cursor-pointer rounded p-0.5 text-[#52636A] hover:bg-[#E4DCCE]/60 dark:text-[#9BB0B8] dark:hover:bg-[#213840]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {loadingStep ? (
                  <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] py-8 text-xs font-medium text-[#52636A] dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#9BB0B8]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#0D6E6E] dark:text-[#2DD4BF]" />
                    <span>{t('ލަފުޒުތައް ލޯޑުކުރަނީ...', 'Loading connections...', lang)}</span>
                  </div>
                ) : filteredNeighbors.length === 0 ? (
                  <div
                    dir={textDir}
                    className="rounded-2xl border border-dashed border-[#E4DCCE] bg-[#FAF7F2]/60 px-4 py-6 text-center text-xs text-[#52636A] dark:border-[#213840] dark:bg-[#0F1E24]/60 dark:text-[#9BB0B8]"
                  >
                    {neighborFilter.trim()
                      ? t('މި ލިޔުމާ ގުޅޭ ލަފުޒެއް ނުފެނުނު', 'No connected words match that filter.', lang)
                      : t('މި ލަފުޒާ ގުޅިފައިވާ އިތުރު ލަފުޒެއް ނެތް', 'No connected words from here. Try backtracking!', lang)}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                    {filteredNeighbors.map((neighbor) => {
                      const alreadyVisited = visitedSet.has(neighbor.id);
                      return (
                        <button
                          key={neighbor.id}
                          type="button"
                          onClick={() => handleNeighborClick(neighbor)}
                          className={`group flex min-w-0 cursor-pointer flex-col justify-between rounded-2xl border p-2.5 sm:p-3 text-start transition ${
                            alreadyVisited
                              ? 'border-[#E4DCCE]/80 bg-[#F2ECE1]/70 opacity-75 hover:border-[#0D6E6E] hover:opacity-100 dark:border-[#213840] dark:bg-[#182C33]/60 dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]'
                              : 'border-[#E4DCCE] bg-[#FAF7F2] hover:border-[#0D6E6E] hover:bg-[var(--bg-surface-hover)] hover:shadow-xs dark:border-[#213840] dark:bg-[#182C33] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div
                              dir="rtl"
                              className="font-display-thaana truncate text-base sm:text-lg font-bold text-[#142126] group-hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:group-hover:text-[#2DD4BF]"
                            >
                              {neighbor.headword}
                            </div>
                            {settings.showRomanization && neighbor.romanized && (
                              <div
                                dir="ltr"
                                className="truncate font-mono text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                              >
                                /{neighbor.romanized}/
                              </div>
                            )}
                          </div>
                          {settings.showEnglish && neighbor.enGloss && (
                            <div
                              dir="ltr"
                              className="mt-1 truncate text-[11px] font-medium text-[#52636A] dark:text-[#9BB0B8]"
                            >
                              {neighbor.enGloss}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Footer Controls: Give Up / Reveal Par Path */}
              <div
                dir={textDir}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4DCCE]/80 pt-3 dark:border-[#213840]"
              >
                <span className="text-[11px] text-[#52636A] dark:text-[#9BB0B8]">
                  {t(
                    'މާނަ، އެއްމާނަ، އަދި މައިލަފުޒުގެ ގުޅުންތަކުން ލަނޑުދަނޑިއަށް ވާޞިލުވޭ',
                    'Hop through definitions, synonyms, and base links to reach the target.',
                    lang
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => void handleGiveUp()}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-[#D95D39]/40 bg-[#D95D39]/8 px-3 py-1.5 text-xs font-semibold text-[#B84524] transition hover:bg-[#D95D39]/15 dark:border-[#FB923C]/40 dark:bg-[#FB923C]/10 dark:text-[#FB923C] dark:hover:bg-[#FB923C]/20"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>
                    {t('ދޫކޮށްލާ · އެންމެ ކުރު މަގު ދައްކާ', 'Give Up / Reveal Par Path', lang)}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Post-Game Comparison Panel */}
          {status !== 'playing' && (
            <div className="space-y-4 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-4 sm:p-5 dark:border-[#213840] dark:bg-[#0F1E24]">
              {/* Result Summary Header */}
              <div dir={textDir} className="text-center">
                <div className="inline-flex items-center gap-1.5 text-sm sm:text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
                  {status === 'won' ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Compass className="h-5 w-5 text-[#D95D39] dark:text-[#FB923C]" />
                  )}
                  <span>
                    {status === 'won'
                      ? hops <= puzzle.par
                        ? t(
                            `މަރުޙަބާ! ޕާރއާ އެއްވަރަށް (${hops} ފިޔަވަޅުން) ވާޞިލުވެއްޖެ!`,
                            `Brilliant! Solved on Par in ${hops} ${hops === 1 ? 'hop' : 'hops'}!`,
                            lang
                          )
                        : t(
                            `މަރުޙަބާ! ${hops} ފިޔަވަޅުން ލަނޑުދަނޑިއަށް ވާޞިލުވެއްޖެ!`,
                            `Target reached in ${hops} ${hops === 1 ? 'hop' : 'hops'}! (Par ${puzzle.par})`,
                            lang
                          )
                      : t(
                          `އެންމެ ކުރު މަގަކީ ${puzzle.par} ފިޔަވަޅު`,
                          `Par Path Revealed (${puzzle.par} hops)`,
                          lang
                        )}
                  </span>
                </div>

                {status === 'won' && hops <= puzzle.par && (
                  <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-600/12 px-3 py-0.5 text-xs font-bold text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{t('އެންމެ ކުރު މަގު!', 'Optimal Par Path!', lang)}</span>
                  </div>
                )}
              </div>

              {/* Side-by-Side Comparison: Your Trail vs Optimal Par Path */}
              <div className="grid gap-3 md:grid-cols-2">
                {/* Your Trail */}
                <div
                  dir={textDir}
                  className="rounded-2xl border border-[#E4DCCE] bg-white p-3.5 dark:border-[#213840] dark:bg-[#132329]"
                >
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#142126] dark:text-[#F1F5F9]">
                      {t('ތިބާގެ މަގު', 'Your Trail', lang)}
                    </span>
                    <span className="rounded-full bg-[#F2ECE1] px-2 py-0.5 text-[11px] font-semibold text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]">
                      {lang === 'en'
                        ? `${hops} ${hops === 1 ? 'hop' : 'hops'}`
                        : `${hops} ފިޔަވަޅު`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {pathIds.map((id, idx) => {
                      const e = entryMap[id];
                      return (
                        <div
                          key={`your-${id}-${idx}`}
                          className="inline-flex items-center gap-1"
                        >
                          {idx > 0 && (
                            <TrailChevron className="h-3.5 w-3.5 shrink-0 text-[#52636A]/60 dark:text-[#9BB0B8]/60" />
                          )}
                          <button
                            type="button"
                            onClick={() => onInspectId(id)}
                            className="thaana-pill inline-flex cursor-pointer flex-col items-start rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 text-xs font-bold text-[#142126] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:text-[#2DD4BF]"
                          >
                            <span dir="rtl">{e?.headword ?? `#${id}`}</span>
                            {settings.showEnglish && e?.enGloss && (
                              <span
                                dir="ltr"
                                className="max-w-[130px] truncate text-[10px] font-normal text-[#52636A] dark:text-[#9BB0B8]"
                              >
                                {e.enGloss}
                              </span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Optimal Par Path */}
                <div
                  dir={textDir}
                  className="rounded-2xl border border-[#0D6E6E]/35 bg-white p-3.5 dark:border-[#2DD4BF]/35 dark:bg-[#132329]"
                >
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                      {t('އެންމެ ކުރު ޕާރ މަގު', 'Optimal Par Path', lang)}
                    </span>
                    <span className="rounded-full bg-[#0D6E6E]/12 px-2 py-0.5 text-[11px] font-bold text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
                      {lang === 'en'
                        ? `Par ${puzzle.par}`
                        : `ޕާރ ${puzzle.par}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {puzzle.optimalPathIds.map((id, idx) => {
                      const e = entryMap[id];
                      return (
                        <div
                          key={`opt-${id}-${idx}`}
                          className="inline-flex items-center gap-1"
                        >
                          {idx > 0 && (
                            <TrailChevron className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E]/60 dark:text-[#2DD4BF]/60" />
                          )}
                          <button
                            type="button"
                            onClick={() => onInspectId(id)}
                            className="thaana-pill inline-flex cursor-pointer flex-col items-start rounded-xl border border-[#0D6E6E]/30 bg-[#0D6E6E]/6 px-2.5 text-xs font-bold text-[#0D6E6E] transition hover:border-[#0D6E6E] hover:bg-[#0D6E6E]/12 dark:border-[#2DD4BF]/30 dark:bg-[#2DD4BF]/10 dark:text-[#2DD4BF] dark:hover:border-[#2DD4BF] dark:hover:bg-[#2DD4BF]/20"
                          >
                            <span dir="rtl">{e?.headword ?? `#${id}`}</span>
                            {settings.showEnglish && e?.enGloss && (
                              <span
                                dir="ltr"
                                className="max-w-[130px] truncate text-[10px] font-normal text-[#52636A] dark:text-[#9BB0B8]"
                              >
                                {e.enGloss}
                              </span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <p
                dir={textDir}
                className="text-center text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
              >
                {t(
                  'ކޮންމެ ލަފުޒަކަށް ފިތައިގެން ރަދީފު މާނަ ބަލާލެވޭނެ',
                  'Tap any word chip above to inspect its full Radheef entry.',
                  lang
                )}
              </p>

              {/* Post-Game Actions */}
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={handleNewPractice}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#D95D39] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#B84524] dark:bg-[#FB923C] dark:text-[#0B161A] dark:hover:bg-[#F97316]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>
                    {isPractice
                      ? t('ދެން އޮތް ތަމްރީނު ޕަޒަލް', 'Next Practice Puzzle', lang)
                      : t('ތަމްރީނު ޕަޒަލްއެއް ކުޅޭ', 'Next Practice Puzzle', lang)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 dark:bg-[#2DD4BF] dark:text-[#0B161A]"
                >
                  <Share2 className="h-4 w-4" />
                  <span>{t('ނަތީޖާ ޝެއަރކުރޭ', 'Share Result', lang)}</span>
                </button>
              </div>

              {shareMsg && (
                <p className="text-center text-xs font-medium text-[#0D6E6E] dark:text-[#2DD4BF]">
                  {shareMsg}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default PathfinderGame;
