import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  Award,
  BarChart3,
  BookOpen,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Crown,
  Download,
  Fish,
  Flame,
  Gamepad2,
  Hexagon,
  Layers,
  Lock,
  Moon,
  Share2,
  Sparkles,
  Star,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import type {
  CategoryTag,
  GamePools,
  ThemeMode,
  UiLanguage,
} from '../types/dictionary.ts';
import type { StoredSrsCard } from '../lib/fsrs.ts';
import type { DailyProgressState } from '../lib/dailyQueue.ts';
import type { TopicQuizStats } from '../lib/topicQuiz.ts';
import { getMetaValue, type GameStats } from '../storage/db.ts';
import {
  CATEGORY_META,
  formatBiLabel,
  getUiDirection,
  t,
} from '../lib/labels.ts';
import {
  computeProgressDashboard,
  type ActivityHeatmapCell,
  type ActivityLogMap,
  type CulturalBadge,
  type SpellingBeeStatsLike,
} from '../lib/progressStats.ts';
import {
  buildProgressCardFilename,
  renderProgressCardToCanvas,
} from '../lib/progressCardCanvas.ts';
import { canvasToPngBlob } from '../lib/wordCardCanvas.ts';
import {
  canUseNativeOrWebShare,
  shareWordCardFile,
} from '../lib/native.ts';
import { useOverlayDialog } from '../hooks/useOverlayDialog.ts';
import { CategoryIcon } from './CategoryIcon.tsx';

export interface ProgressModalProps {
  open: boolean;
  onClose: () => void;
  theme: ThemeMode;
  lang: UiLanguage;
  knownIds: number[];
  srsCards: StoredSrsCard[];
  bookmarkCount: number;
  customDeckCount: number;
  dailyProgress: DailyProgressState | null;
  gamePools: GamePools | null;
  onSelectCategory?: (category: CategoryTag) => void;
}

interface LoadedMetaStats {
  activityLog: ActivityLogMap | null;
  wordleStats: GameStats | null;
  clueStats: GameStats | null;
  topicQuizStats: TopicQuizStats | null;
  pathfinderStats: GameStats | null;
  spellingBeeStats: SpellingBeeStatsLike | null;
}

const EMPTY_META: LoadedMetaStats = {
  activityLog: null,
  wordleStats: null,
  clueStats: null,
  topicQuizStats: null,
  pathfinderStats: null,
  spellingBeeStats: null,
};

const HEATMAP_LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-[#EFE7DA] dark:bg-[#182C33]',
  1: 'bg-[#A7DFD9] dark:bg-[#134E4A]',
  2: 'bg-[#5BBAB1] dark:bg-[#0F766E]',
  3: 'bg-[#218F8B] dark:bg-[#14B8A6]',
  4: 'bg-[#0D6E6E] dark:bg-[#2DD4BF]',
};

const BADGE_ICON_MAP: Record<CulturalBadge['icon'], typeof Trophy> = {
  compass: Compass,
  crown: Crown,
  book: BookOpen,
  flame: Flame,
  fish: Fish,
  sparkles: Sparkles,
  trophy: Trophy,
  hexagon: Hexagon,
  layers: Layers,
  star: Star,
  anchor: Anchor,
  award: Award,
};

export function ProgressModal({
  open,
  onClose,
  theme,
  lang,
  knownIds,
  srsCards,
  bookmarkCount,
  customDeckCount,
  dailyProgress,
  gamePools,
  onSelectCategory,
}: ProgressModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [metaStats, setMetaStats] = useState<LoadedMetaStats>(EMPTY_META);
  const [loadingStats, setLoadingStats] = useState(false);
  const [selectedCell, setSelectedCell] = useState<ActivityHeatmapCell | null>(
    null
  );
  const [hoveredCell, setHoveredCell] = useState<ActivityHeatmapCell | null>(
    null
  );

  const [showSharePreview, setShowSharePreview] = useState(false);
  const [cardTheme, setCardTheme] = useState<ThemeMode>(theme);
  const [renderingCard, setRenderingCard] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  useOverlayDialog(open, onClose, dialogRef);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setCardTheme(theme);
  }, [theme, open]);

  useEffect(() => {
    if (!open) {
      setShowSharePreview(false);
      setShareStatus(null);
      setCopied(false);
      setHoveredCell(null);
      return;
    }

    let active = true;
    setLoadingStats(true);

    Promise.all([
      getMetaValue<ActivityLogMap>('activity_log'),
      getMetaValue<GameStats>('wordle_stats'),
      getMetaValue<GameStats>('clue_stats'),
      getMetaValue<TopicQuizStats>('topic_quiz_stats'),
      getMetaValue<GameStats>('pathfinder_stats'),
      getMetaValue<SpellingBeeStatsLike>('spelling_bee_stats'),
    ])
      .then(
        ([
          activityLog,
          wordleStats,
          clueStats,
          topicQuizStats,
          pathfinderStats,
          spellingBeeStats,
        ]) => {
          if (!active) return;
          setMetaStats({
            activityLog,
            wordleStats,
            clueStats,
            topicQuizStats,
            pathfinderStats,
            spellingBeeStats,
          });
        }
      )
      .catch(() => {
        // Keep defaults on storage read error
      })
      .finally(() => {
        if (active) setLoadingStats(false);
      });

    return () => {
      active = false;
    };
  }, [open]);

  const dashboard = useMemo(
    () =>
      computeProgressDashboard({
        knownIds,
        srsCards,
        bookmarkCount,
        customDeckCount,
        dailyProgress,
        gamePools,
        activityLog: metaStats.activityLog,
        wordleStats: metaStats.wordleStats,
        clueStats: metaStats.clueStats,
        topicQuizStats: metaStats.topicQuizStats,
        pathfinderStats: metaStats.pathfinderStats,
        spellingBeeStats: metaStats.spellingBeeStats,
      }),
    [
      knownIds,
      srsCards,
      bookmarkCount,
      customDeckCount,
      dailyProgress,
      gamePools,
      metaStats,
    ]
  );

  useEffect(() => {
    if (!open || !showSharePreview || !canvasRef.current) return;
    let active = true;
    setRenderingCard(true);
    setShareStatus(null);
    setCopied(false);

    renderProgressCardToCanvas(canvasRef.current, dashboard, {
      theme: cardTheme,
      lang,
    }).finally(() => {
      if (active) setRenderingCard(false);
    });

    return () => {
      active = false;
    };
  }, [open, showSharePreview, dashboard, cardTheme, lang]);

  if (!open) return null;

  const textDir = getUiDirection(lang);
  const isRtl = textDir === 'rtl';
  const canCopyClipboard =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.clipboard?.write) &&
    typeof ClipboardItem !== 'undefined';
  const canNativeShare = canUseNativeOrWebShare();
  const activeHeatmapCell = hoveredCell ?? selectedCell;

  const weekColumns: ActivityHeatmapCell[][] = [];
  for (let i = 0; i < dashboard.heatmap.length; i += 7) {
    weekColumns.push(dashboard.heatmap.slice(i, i + 7));
  }

  const handleDownloadPng = async () => {
    if (!canvasRef.current) return;
    const blob = await canvasToPngBlob(canvasRef.current);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildProgressCardFilename(dashboard.todayKey);
    a.click();
    URL.revokeObjectURL(url);
    setShareStatus(
      t('ކުރިއެރުމުގެ ކާޑު ޑައުންލޯޑްވެއްޖެ (PNG)', 'Progress card downloaded (PNG)!', lang)
    );
  };

  const handleCopyImage = async () => {
    if (!canvasRef.current || !canCopyClipboard) return;
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      if (!blob) return;
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob }),
      ]);
      setCopied(true);
      setShareStatus(
        t('ކުރިއެރުމުގެ ކާޑު ކޮޕީވެއްޖެ!', 'Progress card copied to clipboard!', lang)
      );
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      await handleDownloadPng();
    }
  };

  const handleSharePng = async () => {
    if (!canvasRef.current) return;
    const blob = await canvasToPngBlob(canvasRef.current);
    if (!blob) return;
    const filename = buildProgressCardFilename(dashboard.todayKey);
    const title = t('ކޮށާރު · ކުރިއެރުން', 'Koshaaru · Learning Progress', lang);
    const text = t(
      `ކޮށާރުގައި ${dashboard.totalMastered} ބަސް ދަސްކޮށް، ${dashboard.unlockedBadgeCount}/${dashboard.badges.length} ބެޖު ހޯދައިފިން!`,
      `Mastered ${dashboard.totalMastered} Dhivehi words and unlocked ${dashboard.unlockedBadgeCount}/${dashboard.badges.length} badges on Koshaaru!`,
      lang
    );

    const shared = await shareWordCardFile(blob, filename, title, text);
    if (shared) {
      setShareStatus(t('ޙިއްޞާކުރެވިއްޖެ!', 'Shared successfully!', lang));
      return;
    }
    await handleDownloadPng();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="progress-modal-title"
      className="safe-modal-frame fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-3 sm:px-4 backdrop-blur-[2px]"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative z-10 flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#E4DCCE] bg-[#FAF7F2] shadow-2xl focus:outline-none dark:border-[#213840] dark:bg-[#0B161A]"
        dir="ltr"
      >
        {/* Top Header */}
        <div
          dir={textDir}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4DCCE] bg-white/95 px-4 py-3.5 sm:px-6 dark:border-[#213840] dark:bg-[#132329]/95"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0D6E6E]/12 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="progress-modal-title"
                className="font-display-thaana text-base sm:text-lg font-bold text-[#142126] dark:text-[#F1F5F9]"
              >
                {t('ކުރިއެރުމާއި ތަފާސްހިސާބު', 'Mastery & Progress', lang)}
              </h2>
              <p className="text-[11px] text-[#52636A] dark:text-[#9BB0B8]">
                {t(
                  'ދަސްކުރި ބަސްތަކާއި، 16 ހަފްތާގެ ޙަރަކާތްތެރިކަމާއި ބެޖުތައް',
                  'Vocabulary mastery, 16-week activity, arcade & cultural badges',
                  lang
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2" dir="ltr">
            <button
              type="button"
              onClick={() => setShowSharePreview((v) => !v)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                showSharePreview
                  ? 'border-[#0D6E6E] bg-[#0D6E6E] text-white hover:bg-[#095555] dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]'
                  : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E] hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]'
              }`}
            >
              <Share2 className="h-3.5 w-3.5 shrink-0" />
              <span dir={textDir}>
                {showSharePreview
                  ? t('ޑޭޝްބޯޑަށް ދޭ', 'Back to Stats', lang)
                  : t('ޙިއްޞާކުރޭ (PNG)', 'Share PNG', lang)}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={t('ބަންދުކުރޭ', 'Close progress dashboard', lang)}
              className="cursor-pointer rounded-xl p-1.5 text-[#52636A] transition hover:bg-[#F2ECE1] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="safe-bottom-bar flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {showSharePreview ? (
            /* Share Progress Card PNG Preview View */
            <div className="space-y-4">
              <div
                dir={textDir}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E4DCCE] bg-white px-4 py-3 dark:border-[#213840] dark:bg-[#132329]"
              >
                <span className="text-xs font-semibold text-[#142126] dark:text-[#F1F5F9]">
                  {t('ކާޑުގެ ކުލަ މޯޑު', 'Card Theme', lang)}
                </span>
                <div
                  className="inline-flex items-center rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] p-0.5 dark:border-[#213840] dark:bg-[#182C33]"
                  dir="ltr"
                >
                  <button
                    type="button"
                    onClick={() => setCardTheme('light')}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      cardTheme === 'light'
                        ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    <span>{t('އަލި', 'Light', lang)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardTheme('dark')}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      cardTheme === 'dark'
                        ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    <span>{t('ރޭގަނޑު', 'Dark', lang)}</span>
                  </button>
                </div>
              </div>

              <div className="relative mx-auto aspect-4/5 w-full max-w-[360px] overflow-hidden rounded-2xl border border-[#E4DCCE] shadow-md dark:border-[#213840]">
                <canvas
                  ref={canvasRef}
                  className="h-full w-full object-contain"
                />
                {renderingCard && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/25 backdrop-blur-[1px]">
                    <span className="rounded-xl bg-white/95 px-3 py-1.5 text-xs font-semibold text-[#142126] shadow-xs dark:bg-[#132329]/95 dark:text-[#F1F5F9]">
                      {t('ކާޑު ތައްޔާރުވަނީ...', 'Rendering card...', lang)}
                    </span>
                  </div>
                )}
              </div>

              {shareStatus && (
                <p
                  dir={textDir}
                  className="text-center text-xs font-semibold text-[#0D6E6E] dark:text-[#2DD4BF]"
                >
                  {shareStatus}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {canCopyClipboard && (
                  <button
                    type="button"
                    onClick={() => void handleCopyImage()}
                    className="inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-white px-4 py-2 text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]"
                  >
                    {copied ? (
                      <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    <span dir={textDir}>
                      {copied
                        ? t('ކޮޕީވެއްޖެ', 'Copied', lang)
                        : t('ފޮޓޯ ކޮޕީކުރޭ', 'Copy Image', lang)}
                    </span>
                  </button>
                )}

                {canNativeShare && (
                  <button
                    type="button"
                    onClick={() => void handleSharePng()}
                    className="inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-white px-4 py-2 text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]"
                  >
                    <Share2 className="h-4 w-4" />
                    <span dir={textDir}>{t('ޝެއަރ', 'Share', lang)}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleDownloadPng()}
                  className="inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
                >
                  <Download className="h-4 w-4" />
                  <span dir={textDir}>
                    {t('ޑައުންލޯޑް PNG', 'Download PNG', lang)}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            /* Main Dashboard View */
            <div className="space-y-6">
              {loadingStats && (
                <div
                  dir={textDir}
                  className="rounded-xl border border-[#E4DCCE] bg-white px-3 py-2 text-center text-xs font-medium text-[#52636A] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8]"
                >
                  {t('ތަފާސްހިސާބު ލޯޑުވަނީ...', 'Refreshing progress stats...', lang)}
                </div>
              )}

              {/* 1. KPI Strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
                <div className="rounded-2xl border border-[#E4DCCE] bg-white p-3.5 dark:border-[#213840] dark:bg-[#132329]">
                  <div
                    dir={textDir}
                    className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    <span>{t('ދަސްކުރި ބަސް', 'Words Mastered', lang)}</span>
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold text-[#142126] dark:text-[#F1F5F9]">
                    {dashboard.totalMastered.toLocaleString()}
                  </div>
                  <div
                    dir={textDir}
                    className="mt-1 text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    {t(
                      `އެނގޭ ${dashboard.totalKnown} · މުރާޖަޢާ ${dashboard.totalInSrs}`,
                      `${dashboard.totalKnown} known · ${dashboard.totalInSrs} SRS`,
                      lang
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E4DCCE] bg-white p-3.5 dark:border-[#213840] dark:bg-[#132329]">
                  <div
                    dir={textDir}
                    className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    <span>{t('ދުވަހުގެ ސިލްސިލާ', 'Daily Streak', lang)}</span>
                    <Flame className="h-3.5 w-3.5 shrink-0 text-[#D95D39] dark:text-[#FB923C]" />
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold text-[#D95D39] dark:text-[#FB923C]">
                    {dashboard.dailyStreak}
                    <span className="ml-0.5 text-sm font-semibold">d</span>
                  </div>
                  <div
                    dir={textDir}
                    className="mt-1 text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    {t(
                      `އެންމެ ދިގު: ${dashboard.longestActiveStreak} ދުވަސް`,
                      `Longest: ${dashboard.longestActiveStreak}d`,
                      lang
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E4DCCE] bg-white p-3.5 dark:border-[#213840] dark:bg-[#132329]">
                  <div
                    dir={textDir}
                    className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    <span>{t('ފާހަގަކުރި & ބައިތައް', 'Saved & Decks', lang)}</span>
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold text-[#142126] dark:text-[#F1F5F9]">
                    {dashboard.totalBookmarked.toLocaleString()}
                  </div>
                  <div
                    dir={textDir}
                    className="mt-1 text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    {t(
                      `އަމިއްލަ ބައި: ${dashboard.customDeckCount}`,
                      `${dashboard.customDeckCount} custom ${dashboard.customDeckCount === 1 ? 'deck' : 'decks'}`,
                      lang
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E4DCCE] bg-white p-3.5 dark:border-[#213840] dark:bg-[#132329]">
                  <div
                    dir={textDir}
                    className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    <span>{t('ސަގާފީ ބެޖުތައް', 'Cultural Badges', lang)}</span>
                    <Trophy className="h-3.5 w-3.5 shrink-0 text-[#D95D39] dark:text-[#FB923C]" />
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                    {dashboard.unlockedBadgeCount}
                    <span className="text-sm font-semibold text-[#52636A] dark:text-[#9BB0B8]">
                      /{dashboard.badges.length}
                    </span>
                  </div>
                  <div
                    dir={textDir}
                    className="mt-1 text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                  >
                    {t(
                      `${dashboard.games.totalGamesPlayed} ކުޅިވަރު ކުޅެވިފައި`,
                      `${dashboard.games.totalGamesPlayed} arcade games`,
                      lang
                    )}
                  </div>
                </div>
              </div>

              {/* 2. 16-Week Activity Heatmap */}
              <section className="rounded-2xl border border-[#E4DCCE] bg-white p-4 dark:border-[#213840] dark:bg-[#132329]">
                <div
                  dir={textDir}
                  className="mb-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <h3 className="text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
                      {t('16 ހަފްތާގެ ޙަރަކާތްތެރިކަން', '16-Week Activity Heatmap', lang)}
                    </h3>
                    <p className="text-xs text-[#52636A] dark:text-[#9BB0B8]">
                      {t(
                        `${dashboard.activeDaysLast16Weeks} ޙަރަކާތްތެރި ދުވަސް · ޖުމްލަ ${dashboard.totalActionsLast16Weeks} ޙަރަކާތް`,
                        `${dashboard.activeDaysLast16Weeks} active days · ${dashboard.totalActionsLast16Weeks.toLocaleString()} total actions`,
                        lang
                      )}
                    </p>
                  </div>

                  <div className="min-h-[26px] flex items-center">
                    {activeHeatmapCell && (
                      <span
                        dir="ltr"
                        className="rounded-lg border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#0D6E6E] transition-opacity dark:border-[#213840] dark:bg-[#182C33] dark:text-[#2DD4BF]"
                      >
                        {activeHeatmapCell.dateKey}: {activeHeatmapCell.count}{' '}
                        {t(
                          'ޙަރަކާތް',
                          activeHeatmapCell.count === 1 ? 'action' : 'actions',
                          lang
                        )}
                      </span>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto pb-1">
                  <div
                    className="mx-auto grid w-max grid-flow-col gap-1 sm:gap-1.5"
                    role="grid"
                    aria-label={t('16 ހަފްތާގެ ޙަރަކާތްތެރިކަމުގެ ޗާޓު', '16-week study activity heatmap', lang)}
                    onMouseLeave={() => setHoveredCell(null)}
                  >
                    {weekColumns.map((col, colIdx) => (
                      <div key={colIdx} className="grid grid-rows-7 gap-1 sm:gap-1.5">
                        {col.map((cell) => {
                          const isSelected = selectedCell?.dateKey === cell.dateKey;
                          return (
                            <button
                              key={cell.dateKey}
                              type="button"
                              onClick={() => setSelectedCell(cell)}
                              onMouseEnter={() => setHoveredCell(cell)}
                              onFocus={() => setHoveredCell(cell)}
                              onBlur={() => setHoveredCell(null)}
                              title={`${cell.dateKey}: ${cell.count}`}
                              aria-label={`${cell.dateKey}: ${cell.count}`}
                              className={`h-3.5 w-3.5 sm:h-4 sm:w-4 cursor-pointer touch-manipulation rounded-[4px] transition ${
                                HEATMAP_LEVEL_CLASSES[cell.level]
                              } ${
                                isSelected
                                  ? 'ring-2 ring-[#D95D39] ring-offset-1 ring-offset-white dark:ring-[#FB923C] dark:ring-offset-[#132329]'
                                  : 'hover:ring-1 hover:ring-[#0D6E6E] hover:ring-offset-1 hover:ring-offset-white dark:hover:ring-[#2DD4BF] dark:hover:ring-offset-[#132329]'
                              }`}
                            />
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-[#52636A] dark:text-[#9BB0B8]">
                  <span dir="ltr" className="font-mono">
                    {dashboard.heatmap[0]?.dateKey} → {dashboard.todayKey}
                  </span>
                  <div className="flex items-center gap-1" dir="ltr">
                    <span>{t('މަދު', 'Less', lang)}</span>
                    {([0, 1, 2, 3, 4] as const).map((lvl) => (
                      <span
                        key={lvl}
                        className={`inline-block h-3 w-3 rounded-[3px] ${HEATMAP_LEVEL_CLASSES[lvl]}`}
                      />
                    ))}
                    <span>{t('ގިނަ', 'More', lang)}</span>
                  </div>
                </div>
              </section>

              {/* 3. 12 Topic Mastery Progress Bars */}
              <section className="rounded-2xl border border-[#E4DCCE] bg-white p-4 dark:border-[#213840] dark:bg-[#132329]">
                <div
                  dir={textDir}
                  className="mb-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <h3 className="text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
                    {t('12 މައުޟޫޢުގެ ކުރިއެރުން', '12 Topic Mastery', lang)}
                  </h3>
                  <span className="text-xs text-[#52636A] dark:text-[#9BB0B8]">
                    {onSelectCategory
                      ? t(
                          'މައުޟޫޢަކަށް ފިތާލައިގެން ބަސްތައް ބަލާ',
                          'Tap a topic to browse words',
                          lang
                        )
                      : t('އެނގޭ + މުރާޖަޢާ ބަސްތައް', 'Known + SRS coverage', lang)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {dashboard.topicMastery.map((item) => {
                    const meta = CATEGORY_META[item.category];
                    const widthPct = Math.min(100, Math.max(0, item.pct));
                    const cardContent = (
                      <>
                        <div
                          dir={textDir}
                          className="flex items-center justify-between gap-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${meta.badgeClass}`}
                            >
                              <CategoryIcon
                                category={item.category}
                                className="h-3.5 w-3.5"
                              />
                            </span>
                            <span className="truncate text-xs font-semibold text-[#142126] dark:text-[#F1F5F9]">
                              {formatBiLabel(meta.label, lang)}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1" dir="ltr">
                            <span className="font-mono text-[11px] font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                              {item.masteredCount}/{item.totalInTopic}
                            </span>
                            {onSelectCategory &&
                              (isRtl ? (
                                <ChevronLeft className="h-3.5 w-3.5 text-[#52636A] transition group-hover:text-[#0D6E6E] dark:text-[#9BB0B8] dark:group-hover:text-[#2DD4BF]" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-[#52636A] transition group-hover:text-[#0D6E6E] dark:text-[#9BB0B8] dark:group-hover:text-[#2DD4BF]" />
                              ))}
                          </div>
                        </div>

                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E4DCCE]/80 dark:bg-[#0E1C21]">
                          <div
                            className="h-full rounded-full bg-[#0D6E6E] transition-all dark:bg-[#2DD4BF]"
                            style={{
                              width:
                                item.masteredCount > 0
                                  ? `${Math.max(3, widthPct)}%`
                                  : '0%',
                            }}
                          />
                        </div>

                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          <span dir={textDir}>
                            {t(
                              `އެނގޭ ${item.knownCount} · މުރާޖަޢާ ${item.srsCount}`,
                              `${item.knownCount} known · ${item.srsCount} SRS`,
                              lang
                            )}
                          </span>
                          <span dir="ltr" className="font-mono font-semibold">
                            {item.pct.toFixed(item.pct % 1 === 0 ? 0 : 1)}%
                          </span>
                        </div>
                      </>
                    );

                    if (onSelectCategory) {
                      return (
                        <button
                          key={item.category}
                          type="button"
                          onClick={() => onSelectCategory(item.category)}
                          className="group w-full cursor-pointer touch-manipulation rounded-xl border border-[#E4DCCE]/80 bg-[#FAF7F2] p-3 text-start transition hover:border-[#0D6E6E]/60 hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:hover:border-[#2DD4BF]/60 dark:hover:bg-[#1E3640]"
                        >
                          {cardContent}
                        </button>
                      );
                    }

                    return (
                      <div
                        key={item.category}
                        className="rounded-xl border border-[#E4DCCE]/80 bg-[#FAF7F2] p-3 dark:border-[#213840] dark:bg-[#182C33]"
                      >
                        {cardContent}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 4. 5-Game Arcade Stats Grid */}
              <section className="rounded-2xl border border-[#E4DCCE] bg-white p-4 dark:border-[#213840] dark:bg-[#132329]">
                <div
                  dir={textDir}
                  className="mb-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <Gamepad2 className="h-4 w-4 text-[#D95D39] dark:text-[#FB923C]" />
                    <h3 className="text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
                      {t('5 ކުޅިވަރުގެ ތަފާސްހިސާބު', '5-Game Arcade Stats', lang)}
                    </h3>
                  </div>
                  <span
                    dir="ltr"
                    className="rounded-lg bg-[#FAF7F2] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]"
                  >
                    {dashboard.games.distinctGamesPlayed}/5{' '}
                    {t('ކުޅިވަރު', 'played', lang)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {/* Wordle */}
                  <div className="rounded-xl border border-[#E4DCCE]/80 bg-[#FAF7F2] p-3 dark:border-[#213840] dark:bg-[#182C33]">
                    <div
                      dir={textDir}
                      className="text-xs font-bold text-[#142126] dark:text-[#F1F5F9]"
                    >
                      {t('ބަސްލީ (Wordle)', 'Baslee Wordle', lang)}
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1 text-center">
                      <div>
                        <div className="font-mono text-base font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                          {dashboard.games.wordle.played}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ކުޅުނު', 'Played', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
                          {dashboard.games.wordle.winRatePct}%
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('މޮޅު', 'Win %', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#D95D39] dark:text-[#FB923C]">
                          {dashboard.games.wordle.maxStreak}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ސިލްސިލާ', 'Best', lang)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Clue Challenge */}
                  <div className="rounded-xl border border-[#E4DCCE]/80 bg-[#FAF7F2] p-3 dark:border-[#213840] dark:bg-[#182C33]">
                    <div
                      dir={textDir}
                      className="text-xs font-bold text-[#142126] dark:text-[#F1F5F9]"
                    >
                      {t('މާނައިން ބަސް', 'Clue Challenge', lang)}
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1 text-center">
                      <div>
                        <div className="font-mono text-base font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                          {dashboard.games.clue.played}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ކުޅުނު', 'Played', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
                          {dashboard.games.clue.winRatePct}%
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('މޮޅު', 'Win %', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#D95D39] dark:text-[#FB923C]">
                          {dashboard.games.clue.maxStreak}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ސިލްސިލާ', 'Best', lang)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Topic Quiz */}
                  <div className="rounded-xl border border-[#E4DCCE]/80 bg-[#FAF7F2] p-3 dark:border-[#213840] dark:bg-[#182C33]">
                    <div
                      dir={textDir}
                      className="text-xs font-bold text-[#142126] dark:text-[#F1F5F9]"
                    >
                      {t('މައުޟޫޢު ކުއިޒް', 'Topic Quiz', lang)}
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1 text-center">
                      <div>
                        <div className="font-mono text-base font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                          {dashboard.games.quiz.played}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ކުޅުނު', 'Played', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
                          {dashboard.games.quiz.accuracyPct}%
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ރަނގަޅު', 'Acc %', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#D95D39] dark:text-[#FB923C]">
                          {Math.max(
                            dashboard.games.quiz.bestSprint10,
                            dashboard.games.quiz.bestBlitz60
                          )}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('މަތީ ސްކޯ', 'Best', lang)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Pathfinder */}
                  <div className="rounded-xl border border-[#E4DCCE]/80 bg-[#FAF7F2] p-3 dark:border-[#213840] dark:bg-[#182C33]">
                    <div
                      dir={textDir}
                      className="text-xs font-bold text-[#142126] dark:text-[#F1F5F9]"
                    >
                      {t('ރަދީފު މަގު', 'Pathfinder', lang)}
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1 text-center">
                      <div>
                        <div className="font-mono text-base font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                          {dashboard.games.pathfinder.played}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ކުޅުނު', 'Played', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
                          {dashboard.games.pathfinder.winRatePct}%
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('މޮޅު', 'Win %', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#D95D39] dark:text-[#FB923C]">
                          {dashboard.games.pathfinder.maxStreak}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ސިލްސިލާ', 'Best', lang)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Bas-Koshaaru Spelling Bee */}
                  <div className="rounded-xl border border-[#E4DCCE]/80 bg-[#FAF7F2] p-3 sm:col-span-2 lg:col-span-2 dark:border-[#213840] dark:bg-[#182C33]">
                    <div
                      dir={textDir}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-bold text-[#142126] dark:text-[#F1F5F9]">
                        {t('ބަސް-ކޮށާރު (Spelling Bee)', 'Bas-Koshaaru (Spelling Bee)', lang)}
                      </span>
                      <span
                        dir="ltr"
                        className="font-mono text-[10px] font-semibold text-[#D95D39] dark:text-[#FB923C]"
                      >
                        {dashboard.games.spellingBee.pangramsFound}{' '}
                        {t('ޕެންގްރާމް', 'pangrams', lang)}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1 text-center">
                      <div>
                        <div className="font-mono text-base font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                          {dashboard.games.spellingBee.played}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ކުޅުނު', 'Played', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
                          {dashboard.games.spellingBee.totalWordsFound}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('ހޯދި ލަފުޒު', 'Words', lang)}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-base font-bold text-[#D95D39] dark:text-[#FB923C]">
                          {dashboard.games.spellingBee.bestScore}
                        </div>
                        <div className="text-[10px] text-[#52636A] dark:text-[#9BB0B8]">
                          {t('މަތީ ސްކޯ', 'Best Score', lang)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* 5. 12 Maldivian Cultural Badges Showcase */}
              <section className="rounded-2xl border border-[#E4DCCE] bg-white p-4 dark:border-[#213840] dark:bg-[#132329]">
                <div
                  dir={textDir}
                  className="mb-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <Award className="h-4 w-4 text-[#0D6E6E] dark:text-[#2DD4BF]" />
                    <h3 className="text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
                      {t('ދިވެހި ސަގާފީ ބެޖުތައް (12)', 'Maldivian Cultural Badges (12)', lang)}
                    </h3>
                  </div>
                  <span
                    dir="ltr"
                    className="rounded-lg bg-[#0D6E6E]/10 px-2 py-0.5 font-mono text-[11px] font-bold text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]"
                  >
                    {dashboard.unlockedBadgeCount}/{dashboard.badges.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {dashboard.badges.map((badge) => {
                    const Icon = BADGE_ICON_MAP[badge.icon] ?? Trophy;
                    const clampedProgress = Math.min(badge.progress, badge.target);
                    const pct =
                      badge.target > 0
                        ? Math.min(100, Math.round((clampedProgress / badge.target) * 100))
                        : 0;

                    return (
                      <div
                        key={badge.id}
                        dir={textDir}
                        className={`rounded-2xl border p-3 transition ${
                          badge.unlocked
                            ? 'border-[#0D6E6E]/45 bg-[#0D6E6E]/6 dark:border-[#2DD4BF]/40 dark:bg-[#2DD4BF]/10'
                            : 'border-[#E4DCCE]/80 bg-[#FAF7F2] dark:border-[#213840] dark:bg-[#182C33]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              badge.unlocked
                                ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                                : 'bg-[#EFE7DA] text-[#52636A] dark:bg-[#132329] dark:text-[#9BB0B8]'
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                          </div>

                          {badge.unlocked ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/12 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              <span>{t('ލިބިއްޖެ', 'Unlocked', lang)}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#EFE7DA] px-2 py-0.5 text-[10px] font-semibold text-[#52636A] dark:bg-[#132329] dark:text-[#9BB0B8]">
                              <Lock className="h-2.5 w-2.5 shrink-0" />
                              <span dir="ltr" className="font-mono">
                                {clampedProgress}/{badge.target}
                              </span>
                            </span>
                          )}
                        </div>

                        <div className="mt-2.5 text-xs font-bold text-[#142126] dark:text-[#F1F5F9]">
                          {lang === 'dv' ? badge.titleDv : badge.titleEn}
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-[#52636A] dark:text-[#9BB0B8]">
                          {lang === 'dv'
                            ? badge.descriptionDv
                            : badge.descriptionEn}
                        </p>

                        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E4DCCE]/80 dark:bg-[#0E1C21]">
                          <div
                            className={`h-full rounded-full transition-all ${
                              badge.unlocked
                                ? 'bg-[#0D6E6E] dark:bg-[#2DD4BF]'
                                : 'bg-[#D95D39]/70 dark:bg-[#FB923C]/70'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
