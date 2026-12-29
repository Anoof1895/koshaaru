import { useEffect, useState } from 'react';
import {
  Flame,
  RefreshCw,
  CheckCircle2,
  GitBranch,
  Sparkles,
  BookOpenCheck,
  Share2,
  Compass,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Layers,
  Star,
} from 'lucide-react';
import type {
  CategoryTag,
  DailyTarget,
  DeckKey,
  DictionaryEntry,
  UserSettings,
} from '../types/dictionary.ts';
import type { CustomCollection } from '../lib/collections.ts';
import type { DailyProgressState } from '../lib/dailyQueue.ts';
import {
  CATEGORY_KEYS,
  CATEGORY_META,
  CORE_DECK_KEYS,
  DECK_LABELS,
  categoryToDeckKey,
  customToDeckKey,
  formatBiLabel,
  formatCount,
  getDeckBiLabel,
  getUiDirection,
  isCustomDeckKey,
  isTopicDeckKey,
  t,
} from '../lib/labels.ts';
import { CategoryIcon } from '../components/CategoryIcon.tsx';
import { EnglishSummary } from '../components/EnglishSummary.tsx';
import { MetadataBadges } from '../components/MetadataBadges.tsx';
import { SenseText } from '../components/SenseText.tsx';

interface Props {
  settings: UserSettings;
  progress: DailyProgressState | null;
  dailyEntries: DictionaryEntry[];
  familyLookup: Record<number, DictionaryEntry>;
  headwordSet: Set<string>;
  categoryPools?: Record<CategoryTag, number[]>;
  customCollections?: CustomCollection[];
  loading: boolean;
  onChangeTarget: (target: DailyTarget) => void;
  onToggleDeck: (deck: DeckKey) => void;
  onSwapKnown: (entryId: number) => void;
  onCompleteDailyWord: (entryId: number) => void;
  onRefreshUncompleted: () => void;
  onToggleEnglish: (enabled: boolean) => void;
  onInspectId: (id: number) => void;
  onInspectHeadword: (hw: string) => void;
  onShareEntry: (entry: DictionaryEntry) => void;
  onSelectCategory?: (category: CategoryTag) => void;
  bookmarkSet?: Set<number>;
  onToggleBookmark?: (entryId: number) => void;
}

export function DailyWordsView({
  settings,
  progress,
  dailyEntries,
  familyLookup,
  headwordSet,
  categoryPools,
  customCollections = [],
  loading,
  onChangeTarget,
  onToggleDeck,
  onSwapKnown,
  onCompleteDailyWord,
  onRefreshUncompleted,
  onInspectId,
  onInspectHeadword,
  onShareEntry,
  onSelectCategory,
  bookmarkSet,
  onToggleBookmark,
}: Props) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);
  const [expandedFamilies, setExpandedFamilies] = useState<Record<number, boolean>>({});
  const hasActiveTopicDecks = settings.activeDecks.some((d) => isTopicDeckKey(d));
  const hasActiveCustomDecks = settings.activeDecks.some((d) =>
    isCustomDeckKey(d)
  );
  const [showTopicDecks, setShowTopicDecks] = useState<boolean>(() =>
    hasActiveTopicDecks
      ? true
      : typeof window !== 'undefined'
      ? window.innerWidth >= 768
      : true
  );
  const [mobileDecksOpen, setMobileDecksOpen] = useState(false);
  const [showBundleTip, setShowBundleTip] = useState(false);

  const completedSet = new Set(progress?.completedIds ?? []);
  const completedCount = dailyEntries.filter((e) => completedSet.has(e.id)).length;
  const totalCount = dailyEntries.length || settings.dailyTarget;
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const streak = progress?.streakCount ?? 0;

  const primaryDeck = settings.activeDecks[0] ?? 'curated';
  const primaryDeckLabel = formatBiLabel(
    getDeckBiLabel(primaryDeck, customCollections),
    lang
  )
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
  const extraDeckCount = Math.max(0, settings.activeDecks.length - 1);

  const selectableCustomCollections = customCollections.filter(
    (c) => c.entryIds.length > 0
  );

  const customDecksStrip =
    selectableCustomCollections.length > 0 ? (
      <div className="rounded-2xl border border-[#E4DCCE]/80 bg-[#FAF7F2]/80 p-3 dark:border-[#213840] dark:bg-[#0F1E24]">
        <div
          dir={textDir}
          className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]"
        >
          <span className="inline-flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
            <span>{t('އަމިއްލަ ބަސް ޑެކްތައް:', 'Your Custom Decks:', lang)}</span>
          </span>
          {hasActiveCustomDecks && (
            <button
              type="button"
              onClick={() => onToggleDeck('curated')}
              className="shrink-0 cursor-pointer text-[#D95D39] hover:underline dark:text-[#FB923C]"
            >
              {t('މައިގަނޑު ރަދީފަށް ބަދަލުކުރޭ', 'Reset to Core Curated', lang)}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {selectableCustomCollections.map((col) => {
            const deckKey = customToDeckKey(col.id);
            const active = settings.activeDecks.includes(deckKey);
            return (
              <button
                key={deckKey}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleDeck(deckKey)}
                className={`thaana-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? 'border-[#D95D39] bg-[#D95D39] text-white shadow-xs dark:border-[#FB923C] dark:bg-[#FB923C] dark:text-[#0B161A]'
                    : 'border-[#E4DCCE] bg-white text-[#142126] hover:border-[#0D6E6E]/50 hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-[160px] truncate">{col.name}</span>
                <span
                  dir="ltr"
                  className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                    active
                      ? 'bg-white/20 text-white dark:bg-[#0B161A]/20 dark:text-[#0B161A]'
                      : 'bg-[#F2ECE1] text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]'
                  }`}
                >
                  {col.entryIds.length}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    ) : null;

  useEffect(() => {
    if (dailyEntries.length > 0 && Object.keys(expandedFamilies).length === 0) {
      setExpandedFamilies({ [dailyEntries[0].id]: true });
    }
  }, [dailyEntries, expandedFamilies]);

  const topicDecksGrid = (
    <div className="rounded-2xl border border-[#E4DCCE]/80 bg-[#FAF7F2]/80 p-3 dark:border-[#213840] dark:bg-[#0F1E24]">
      <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
        <span dir={textDir}>
          {t(
            'ވަކި މައުޟޫޢަކުން ދުވަހުގެ ބަސް ދަސްކުރެއްވުމަށް އިޚްތިޔާރުކުރައްވާ:',
            'Choose 1 or more Maldivian Topic Study Decks for your daily words:',
            lang
          )}
        </span>
        {hasActiveTopicDecks && (
          <button
            type="button"
            onClick={() => onToggleDeck('curated')}
            className="shrink-0 cursor-pointer text-[#D95D39] hover:underline dark:text-[#FB923C]"
          >
            {t('މައިގަނޑު ރަދީފަށް ބަދަލުކުރޭ', 'Reset to Core Curated', lang)}
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {CATEGORY_KEYS.map((cat) => {
          const deckKey = categoryToDeckKey(cat);
          const meta = CATEGORY_META[cat];
          const active = settings.activeDecks.includes(deckKey);
          const count = categoryPools?.[cat]?.length;
          return (
            <button
              key={deckKey}
              type="button"
              aria-pressed={active}
              onClick={() => onToggleDeck(deckKey)}
              className={`thaana-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                active
                  ? 'border-[#0D6E6E] bg-[#0D6E6E] text-white shadow-xs dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                  : 'border-[#E4DCCE] bg-white text-[#142126] hover:border-[#0D6E6E]/50 hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]'
              }`}
            >
              <CategoryIcon category={cat} className="h-3.5 w-3.5 shrink-0" />
              <span dir={textDir}>{formatBiLabel(meta.label, lang)}</span>
              {typeof count === 'number' && (
                <span
                  dir="ltr"
                  className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                    active
                      ? 'bg-white/20 text-white dark:bg-[#0B161A]/20 dark:text-[#0B161A]'
                      : 'bg-[#F2ECE1] text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]'
                  }`}
                >
                  {count.toLocaleString()}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Compact 2-Row Mobile Control Card (< 768px) */}
      <section className="rounded-2xl border border-[#E4DCCE] bg-white p-3 shadow-xs md:hidden dark:border-[#213840] dark:bg-[#132329]">
        {/* Row 1: Streak + Compact Progress + 1 | 3 | 5 Selector */}
        <div className="flex items-center justify-between gap-2.5" dir="ltr">
          <div
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-bold text-[#142126] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9]"
            title={t('ސްޓްރީކް', 'Daily Streak', lang)}
          >
            <Flame className="h-3.5 w-3.5 shrink-0 text-[#D95D39] dark:text-[#FB923C]" />
            <span>{lang === 'en' ? `${streak}d` : `${streak}ދ`}</span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
              <span>
                {completedCount}/{totalCount} · {pct}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F2ECE1] dark:bg-[#182C33]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#0D6E6E] to-[#199A9A] transition-all duration-300 dark:from-[#2DD4BF] dark:to-[#14B8A6]"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          <div
            role="group"
            aria-label={t('ދުވާލަކު ބަހުގެ އަދަދު', 'Daily word count', lang)}
            className="inline-flex shrink-0 items-center rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] p-0.5 dark:border-[#213840] dark:bg-[#182C33]"
          >
            {([1, 3, 5] as DailyTarget[]).map((num) => (
              <button
                key={num}
                type="button"
                aria-pressed={settings.dailyTarget === num}
                onClick={() => onChangeTarget(num)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  settings.dailyTarget === num
                    ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                    : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {num}
              </button>
            ))}
          </div>
        </div>

        {/* Row 2: Active Deck Selector Chip + Shuffle Unstudied + Info (?) */}
        <div
          dir={textDir}
          className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-[#E4DCCE]/70 pt-2.5 dark:border-[#213840]"
        >
          <button
            type="button"
            aria-expanded={mobileDecksOpen}
            onClick={() => setMobileDecksOpen((v) => !v)}
            className={`inline-flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
              mobileDecksOpen || hasActiveTopicDecks || hasActiveCustomDecks
                ? 'border-[#0D6E6E] bg-[#0D6E6E]/10 text-[#0D6E6E] hover:bg-[#0D6E6E]/16 dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF] dark:hover:bg-[#2DD4BF]/24'
                : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E]/50 hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]'
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <Compass className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
              <span className="truncate leading-[1.7]">
                {lang === 'en'
                  ? `Deck: ${primaryDeckLabel}${extraDeckCount > 0 ? ` +${extraDeckCount}` : ''}`
                  : `ބައި: ${primaryDeckLabel}${extraDeckCount > 0 ? ` +${extraDeckCount}` : ''}`}
              </span>
            </span>
            {mobileDecksOpen ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
            )}
          </button>

          <div className="flex shrink-0 items-center gap-1" dir="ltr">
            <button
              type="button"
              onClick={onRefreshUncompleted}
              title={t('އައު ބަސްތަކެއް ގެނޭ', 'Shuffle Unstudied', lang)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-semibold text-[#52636A] transition hover:border-[#0D6E6E] hover:bg-[#F2ECE1] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640] dark:hover:text-[#2DD4BF]"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" />
              <span dir={textDir} className="leading-[1.7]">
                {t('އައު ބަސް', 'Shuffle', lang)}
              </span>
            </button>

            <button
              type="button"
              aria-expanded={showBundleTip}
              aria-label={t('ދުވަހުގެ ބަސްތައް މަސައްކަތްކުރާ ގޮތް', 'How daily bundles work', lang)}
              title={t('ދުވަހުގެ ބަސްތައް މަސައްކަތްކުރާ ގޮތް', 'How daily bundles work', lang)}
              onClick={() => setShowBundleTip((v) => !v)}
              className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border transition ${
                showBundleTip
                  ? 'border-[#0D6E6E] bg-[#0D6E6E]/10 text-[#0D6E6E] hover:bg-[#0D6E6E]/16 dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF] dark:hover:bg-[#2DD4BF]/25'
                  : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:border-[#0D6E6E]/50 hover:bg-[#F2ECE1] hover:text-[#142126] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Collapsible "How daily bundles work" Tip */}
        {showBundleTip && (
          <p
            dir={textDir}
            className="mt-2.5 rounded-xl border border-[#0D6E6E]/25 bg-[#0D6E6E]/8 px-3 py-2 text-xs leading-relaxed text-[#142126] dark:border-[#2DD4BF]/25 dark:bg-[#2DD4BF]/10 dark:text-[#F1F5F9]"
          >
            {t(
              'މޫދު އާއިލާތަކާއެކު ދުވާލަކު 1، 3 ނުވަތަ 5 ބަސް ދަސްކުރައްވާ — އެނގޭ ބަހެއް ނަމަ ވަގުތުން ބަދަލުކޮށްލެވޭނެ.',
              'Learn 1, 3, or 5 words daily with root-word bundles. Swap any word you already know, or tap Learn & Schedule to add it to FSRS review.',
              lang
            )}
          </p>
        )}

        {/* Collapsible Mobile Study Decks & Topic Decks Drawer */}
        {mobileDecksOpen && (
          <div className="mt-2.5 space-y-2.5 border-t border-[#E4DCCE]/70 pt-2.5 dark:border-[#213840]">
            <div dir={textDir} className="flex flex-wrap items-center gap-1.5">
              {CORE_DECK_KEYS.map((deck) => {
                const active = settings.activeDecks.includes(deck);
                return (
                  <button
                    key={deck}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onToggleDeck(deck)}
                    className={`thaana-pill cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${
                      active
                        ? 'border-[#0D6E6E] bg-[#0D6E6E]/12 text-[#0D6E6E] dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                        : 'border-[#E4DCCE] bg-transparent text-[#52636A] hover:bg-[#F2ECE1] dark:border-[#213840] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {formatBiLabel(DECK_LABELS[deck], lang)}
                  </button>
                );
              })}
            </div>
            {customDecksStrip}
            {topicDecksGrid}
          </div>
        )}
      </section>

      {/* Desktop Daily Hero Banner (>= 768px) */}
      <section className="hidden rounded-3xl border border-[#E4DCCE] bg-white p-6 shadow-xs md:block dark:border-[#213840] dark:bg-[#132329]">
        <div
          dir={textDir}
          className="flex items-start justify-between gap-6"
        >
          <div className="min-w-0 flex-1">
            <div className="thaana-pill inline-flex items-center gap-1.5 rounded-full bg-[#0D6E6E]/10 px-3 text-xs font-semibold text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>
                {t('މިއަދުގެ ބަސްތައް', "Today's Learning Set", lang)}
              </span>
            </div>
            <h1 className="font-display-thaana mt-2 text-3xl font-bold text-[#142126] dark:text-[#F1F5F9]">
              {t('ދުވަހުގެ ބަސް ދަސްކުރުން', 'Daily Dhivehi Words', lang)}
            </h1>
            <p className="mt-1 text-sm text-[#52636A] dark:text-[#9BB0B8]">
              {t(
                'މޫދު އާއިލާތަކާއެކު ދުވާލަކު 1، 3 ނުވަތަ 5 ބަސް ދަސްކުރައްވާ — އެނގޭ ބަހެއް ނަމަ ވަގުތުން ބަދަލުކޮށްލެވޭނެ.',
                'Learn 1, 3, or 5 words daily with root-word bundles. Swap any word you already know.',
                lang
              )}
            </p>
          </div>

          {/* Streak & Quota */}
          <div className="flex shrink-0 items-center gap-3" dir="ltr">
            <div className="flex items-center gap-2 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3.5 py-2 dark:border-[#213840] dark:bg-[#182C33]">
              <Flame className="h-5 w-5 text-[#D95D39] dark:text-[#FB923C]" />
              <div className="space-y-0.5">
                <div
                  dir={textDir}
                  className="text-[11px] leading-[1.75] text-[#52636A] dark:text-[#9BB0B8]"
                >
                  {t('ސްޓްރީކް', 'Streak', lang)}
                </div>
                <div
                  dir={textDir}
                  className="text-sm font-bold leading-[1.75] text-[#142126] dark:text-[#F1F5F9]"
                >
                  {lang === 'en' ? formatCount(streak, 'day') : `${streak} ދުވަސް`}
                </div>
              </div>
            </div>

            <div className="flex items-center rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-1 dark:border-[#213840] dark:bg-[#182C33]">
              {([1, 3, 5] as DailyTarget[]).map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => onChangeTarget(num)}
                  className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    settings.dailyTarget === num
                      ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                      : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#52636A] dark:text-[#9BB0B8]">
            <span>
              {lang === 'en' ? (
                <span dir="ltr">{`Today's Progress: ${completedCount} / ${totalCount}`}</span>
              ) : (
                <>
                  މިއަދުގެ ކުރިއެރުން:{' '}
                  <span dir="ltr" className="inline-block">
                    {completedCount} / {totalCount}
                  </span>
                </>
              )}
            </span>
            <span dir="ltr">{pct}%</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F2ECE1] dark:bg-[#182C33]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0D6E6E] to-[#199A9A] transition-all duration-300 dark:from-[#2DD4BF] dark:to-[#14B8A6]"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Active Study Decks (Core & Register Decks + Topic Study Decks) */}
        <div className="mt-4 space-y-3 border-t border-[#E4DCCE]/70 pt-3.5 dark:border-[#213840]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                dir={textDir}
                className="text-xs font-semibold text-[#52636A] dark:text-[#9BB0B8]"
              >
                {t('ބަސް ނަގާ ބައިތައް:', 'Study Decks:', lang)}
              </span>
              {CORE_DECK_KEYS.map((deck) => {
                const active = settings.activeDecks.includes(deck);
                return (
                  <button
                    key={deck}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onToggleDeck(deck)}
                    className={`thaana-pill cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${
                      active
                        ? 'border-[#0D6E6E] bg-[#0D6E6E]/12 text-[#0D6E6E] dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                        : 'border-[#E4DCCE] bg-transparent text-[#52636A] hover:bg-[#F2ECE1] dark:border-[#213840] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {formatBiLabel(DECK_LABELS[deck], lang)}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setShowTopicDecks((v) => !v)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                  hasActiveTopicDecks
                    ? 'border-[#D95D39] bg-[#D95D39]/12 text-[#B84524] dark:border-[#FB923C] dark:bg-[#FB923C]/15 dark:text-[#FB923C]'
                    : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:border-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
                }`}
              >
                <Compass className="h-3.5 w-3.5" />
                <span dir={textDir}>
                  {t('މައުޟޫޢީ ބައިތައް (12)', 'Topic Decks (12)', lang)}
                </span>
                {showTopicDecks ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onRefreshUncompleted}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1 text-xs font-medium text-[#52636A] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:text-[#2DD4BF]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('އައު ބަސްތަކެއް ގެނޭ', 'Shuffle Unstudied', lang)}</span>
            </button>
          </div>

          {/* Selectable Custom Study Decks */}
          {customDecksStrip}

          {/* Selectable Topic Study Decks Grid */}
          {showTopicDecks && topicDecksGrid}
        </div>
      </section>

      {/* Word Family Cards */}
      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: settings.dailyTarget }).map((_, i) => (
            <div
              key={i}
              className="h-48 animate-pulse rounded-3xl border border-[#E4DCCE] bg-white/70 dark:border-[#213840] dark:bg-[#132329]/70"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {dailyEntries.map((entry, idx) => {
            const isCompleted = completedSet.has(entry.id);
            const isBookmarked = Boolean(bookmarkSet?.has(entry.id));
            const famMembers = entry.familyIds
              .map((id) => familyLookup[id])
              .filter((x): x is DictionaryEntry => Boolean(x))
              .slice(0, 6);
            const famOpen = Boolean(expandedFamilies[entry.id]);

            return (
              <article
                key={entry.id}
                className={`rounded-3xl border p-5 sm:p-6 transition shadow-xs ${
                  isCompleted
                    ? 'border-emerald-500/35 bg-emerald-50/40 dark:border-emerald-500/30 dark:bg-emerald-950/15'
                    : 'border-[#E4DCCE] bg-white dark:border-[#213840] dark:bg-[#132329]'
                }`}
              >
                {/* Header */}
                <div
                  dir="rtl"
                  className="flex flex-wrap items-start justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F2ECE1] text-xs font-bold text-[#0D6E6E] dark:bg-[#182C33] dark:text-[#2DD4BF]">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        dir="rtl"
                        onClick={() => onInspectId(entry.id)}
                        className="font-display-thaana cursor-pointer text-right text-2xl sm:text-3xl font-bold text-[#142126] transition hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]"
                      >
                        {entry.headword}
                      </button>
                    </div>
                    {settings.showRomanization && entry.romanized && (
                      <div className="mt-1 ps-9 text-right">
                        <span
                          className="inline-block font-mono text-xs text-[#52636A] dark:text-[#9BB0B8]"
                          dir="ltr"
                        >
                          /{entry.romanized}/
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2" dir="ltr">
                    {onToggleBookmark && (
                      <button
                        type="button"
                        aria-pressed={isBookmarked}
                        aria-label={
                          isBookmarked
                            ? t('ބުކްމާކުން ނަގާ', 'Remove bookmark', lang)
                            : t('ބުކްމާކް ކުރޭ', 'Bookmark word', lang)
                        }
                        title={
                          isBookmarked
                            ? t('ބުކްމާކުން ނަގާ', 'Remove bookmark', lang)
                            : t('ބުކްމާކް ކުރޭ', 'Bookmark word', lang)
                        }
                        onClick={() => onToggleBookmark(entry.id)}
                        className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                          isBookmarked
                            ? 'border-amber-400/70 bg-amber-500/12 text-amber-700 hover:bg-amber-500/20 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/25'
                            : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:border-amber-400 hover:text-amber-700 dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-amber-400 dark:hover:text-amber-300'
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isBookmarked
                              ? 'fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400'
                              : ''
                          }`}
                        />
                        <span dir={textDir}>
                          {isBookmarked
                            ? t('ރައްކާކުރެވިފައި', 'Saved', lang)
                            : t('ރައްކާކުރޭ', 'Save', lang)}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onShareEntry(entry)}
                      title={t('ބަސް ކާޑު ޙިއްޞާކުރޭ', 'Share Word Card (PNG)', lang)}
                      className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#52636A] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF] dark:hover:text-[#2DD4BF]"
                    >
                      <Share2 className="h-3.5 w-3.5 shrink-0" />
                      <span dir={textDir}>{t('ކާޑު', 'Share Card', lang)}</span>
                    </button>

                    {!isCompleted && (
                      <button
                        type="button"
                        onClick={() => onSwapKnown(entry.id)}
                        className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#52636A] transition hover:border-[#D95D39] hover:text-[#B84524] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#FB923C] dark:hover:text-[#FB923C]"
                      >
                        <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                        <span dir={textDir}>
                          {t('މި ބަސް އެނގޭ (ބަދަލުކުރޭ)', 'Already know this', lang)}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isCompleted}
                      onClick={() => onCompleteDailyWord(entry.id)}
                      className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                        isCompleted
                          ? 'bg-emerald-600/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : 'bg-[#0D6E6E] text-white hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]'
                      }`}
                    >
                      {isCompleted ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          <span dir={textDir}>
                            {t('ދަސްވެއްޖެ (FSRS ގައި)', 'Scheduled in FSRS', lang)}
                          </span>
                        </>
                      ) : (
                        <>
                          <BookOpenCheck className="h-4 w-4" />
                          <span dir={textDir}>
                            {t('ދަސްވެއްޖެ — މުރާޖަޢާއަށް ލާ', 'Learn & Schedule', lang)}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Badges */}
                <div dir="rtl" className="mt-3">
                  <MetadataBadges
                    entry={entry}
                    lang={lang}
                    onSelectCategory={onSelectCategory}
                  />
                </div>

                <EnglishSummary entry={entry} showEnglish={settings.showEnglish} />

                {/* Hyperlinked Senses */}
                <ol
                  dir="rtl"
                  className="mt-4 space-y-2 border-t border-[#E4DCCE]/60 pt-4 dark:border-[#213840]"
                >
                  {entry.senses.map((sense, sIdx) => (
                    <li
                      key={sIdx}
                      className="flex gap-2.5 text-base text-[#142126] dark:text-[#F1F5F9]"
                    >
                      <span className="mt-1.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F2ECE1] text-[11px] font-bold text-[#0D6E6E] dark:bg-[#182C33] dark:text-[#2DD4BF]">
                        {sIdx + 1}
                      </span>
                      <SenseText
                        text={sense}
                        currentHeadword={entry.headword}
                        headwordSet={headwordSet}
                        onSelectHeadword={onInspectHeadword}
                      />
                    </li>
                  ))}
                </ol>

                {/* Root-Word Family Bundle */}
                {famMembers.length > 0 && (
                  <div className="mt-4 rounded-2xl border border-[#E4DCCE]/80 bg-[#FAF7F2]/80 p-3.5 dark:border-[#213840] dark:bg-[#0F1E24]">
                    <button
                      type="button"
                      dir={textDir}
                      onClick={() =>
                        setExpandedFamilies((prev) => ({
                          ...prev,
                          [entry.id]: !prev[entry.id],
                        }))
                      }
                      className="flex w-full cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-[#0D6E6E] dark:text-[#2DD4BF]"
                    >
                      <span className="flex items-center gap-1.5">
                        <GitBranch className="h-4 w-4" />
                        {t(
                          `މޫދު އާއިލާ (${famMembers.length} ގުޅޭ ބަސް)`,
                          `Root Family Bundle (${famMembers.length} related)`,
                          lang
                        )}
                        {entry.familyRoot && (
                          <span
                            dir="rtl"
                            className="rounded-md bg-white px-2 py-0.5 text-[11px] text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]"
                          >
                            {entry.familyRoot}
                          </span>
                        )}
                      </span>
                      <span>{famOpen ? '▲' : '▼'}</span>
                    </button>

                    {famOpen && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {famMembers.map((fam) => (
                          <button
                            key={fam.id}
                            type="button"
                            dir="rtl"
                            onClick={() => onInspectId(fam.id)}
                            className="cursor-pointer rounded-xl border border-[#E4DCCE] bg-white p-2.5 text-start transition hover:border-[#0D6E6E] dark:border-[#213840] dark:bg-[#132329] dark:hover:border-[#2DD4BF]"
                          >
                            <div className="text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
                              {fam.headword}
                            </div>
                            <div className="mt-0.5 line-clamp-1 text-xs leading-[2] text-[#52636A] dark:text-[#9BB0B8]">
                              {fam.senses[0]}
                            </div>
                            {settings.showEnglish && fam.enGloss && (
                              <div
                                dir="ltr"
                                className="mt-0.5 line-clamp-1 text-left text-[11px] font-medium text-[#0D6E6E] dark:text-[#2DD4BF]"
                              >
                                {fam.enGloss}
                              </div>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
