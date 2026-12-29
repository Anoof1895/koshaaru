import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  Brain,
  CheckCircle2,
  Eye,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type { DeckKey, DictionaryEntry, UserSettings } from '../types/dictionary.ts';
import type { CustomCollection } from '../lib/collections.ts';
import type { ReviewPreviewOption, StoredSrsCard, Grade } from '../lib/fsrs.ts';
import { previewSrsRatings } from '../lib/fsrs.ts';
import { formatInterval } from '../lib/date.ts';
import { getUiDirection, t } from '../lib/labels.ts';
import { EnglishSummary } from '../components/EnglishSummary.tsx';
import { MetadataBadges } from '../components/MetadataBadges.tsx';
import { SenseText } from '../components/SenseText.tsx';
import { triggerHaptic } from '../lib/native.ts';

const CollectionsManager = lazy(() =>
  import('../components/CollectionsManager.tsx').then((m) => ({
    default: m.CollectionsManager,
  }))
);

const NOOP = () => {};

interface Props {
  settings: UserSettings;
  srsCards: StoredSrsCard[];
  knownIds: number[];
  bookmarkIds?: number[];
  customCollections?: CustomCollection[];
  activeDailyDecks?: DeckKey[];
  focusDecksTrigger?: number;
  entriesById: Record<number, DictionaryEntry>;
  headwordSet: Set<string>;
  onEnsureEntries?: (ids: number[]) => Promise<DictionaryEntry[] | void> | unknown;
  onRateCard: (entryId: number, grade: Grade) => Promise<void>;
  onMarkKnown: (entryId: number) => void;
  onUnmarkKnown: (entryId: number) => void;
  onRemoveSrsCard: (entryId: number) => void;
  onToggleBookmark?: (entryId: number) => void;
  onAddToSrs?: (entryId: number) => void;
  onCreateCollection?: (name: string, description?: string) => void;
  onRenameCollection?: (id: string, name: string, description?: string) => void;
  onDeleteCollection?: (id: string) => void;
  onRemoveWordFromCollection?: (collectionId: string, entryId: number) => void;
  onStudyCollectionInFsrs?: (entryIds: number[]) => void;
  onUseCollectionInDailyWords?: (collectionId: string) => void;
  onInspectId: (id: number) => void;
  onInspectHeadword: (hw: string) => void;
  onNavigateDaily: () => void;
}

const KNOWN_PAGE_SIZE = 60;

const GRADE_STYLES: Record<number, string> = {
  1: 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/60',
  2: 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-950/60',
  3: 'border-[#0D6E6E]/40 bg-[#0D6E6E]/10 text-[#0D6E6E] hover:bg-[#0D6E6E]/20 dark:border-[#2DD4BF]/40 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF] dark:hover:bg-[#2DD4BF]/25',
  4: 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/60',
};

export function ReviewView({
  settings,
  srsCards,
  knownIds,
  bookmarkIds = [],
  customCollections = [],
  activeDailyDecks = [],
  focusDecksTrigger = 0,
  entriesById,
  headwordSet,
  onEnsureEntries,
  onRateCard,
  onMarkKnown,
  onUnmarkKnown,
  onRemoveSrsCard,
  onToggleBookmark,
  onAddToSrs,
  onCreateCollection,
  onRenameCollection,
  onDeleteCollection,
  onRemoveWordFromCollection,
  onStudyCollectionInFsrs,
  onUseCollectionInDailyWords,
  onInspectId,
  onInspectHeadword,
  onNavigateDaily,
}: Props) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);
  const [revealed, setRevealed] = useState(false);
  const [previews, setPreviews] = useState<ReviewPreviewOption[]>([]);
  const [activeTab, setActiveTab] = useState<
    'queue' | 'deck' | 'known' | 'saved' | 'decks'
  >('queue');
  const [knownLimit, setKnownLimit] = useState(KNOWN_PAGE_SIZE);
  const [savedLimit, setSavedLimit] = useState(KNOWN_PAGE_SIZE);

  useEffect(() => {
    if (focusDecksTrigger > 0) {
      setActiveTab('decks');
    }
  }, [focusDecksTrigger]);

  const visibleKnownIds = knownIds.slice(0, knownLimit);
  const visibleSavedIds = bookmarkIds.slice(0, savedLimit);
  const srsIdSet = new Set(srsCards.map((c) => c.entryId));

  // Lazily fetch missing entry metadata for visible Known Words (supports >120 known words)
  useEffect(() => {
    if (activeTab !== 'known' || !onEnsureEntries) return;
    const missing = visibleKnownIds.filter((id) => !entriesById[id]);
    if (missing.length > 0) {
      void onEnsureEntries(missing);
    }
  }, [activeTab, visibleKnownIds.join(','), entriesById, onEnsureEntries]);

  // Lazily fetch missing entry metadata for visible Saved / Bookmarked Words
  useEffect(() => {
    if (activeTab !== 'saved' || !onEnsureEntries) return;
    const missing = visibleSavedIds.filter((id) => !entriesById[id]);
    if (missing.length > 0) {
      void onEnsureEntries(missing);
    }
  }, [activeTab, visibleSavedIds.join(','), entriesById, onEnsureEntries]);

  const now = new Date();
  const dueCards = srsCards
    .filter((c) => new Date(c.dueAt).getTime() <= now.getTime())
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());

  const currentCard = dueCards[0] ?? null;
  const currentEntry = currentCard ? entriesById[currentCard.entryId] : null;

  useEffect(() => {
    setRevealed(false);
    if (!currentCard) {
      setPreviews([]);
      return;
    }
    let active = true;
    previewSrsRatings(currentCard, new Date()).then((opts) => {
      if (active) setPreviews(opts);
    });
    return () => {
      active = false;
    };
  }, [currentCard]);

  // Desktop keyboard shortcuts for fast FSRS sessions (Space/Enter to reveal, K for Already Known, 1-4 to rate)
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {});
  shortcutRef.current = (e: KeyboardEvent) => {
    if (activeTab !== 'queue' || !currentCard || !currentEntry) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const target = e.target;
    if (
      target instanceof Element &&
      (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
        (target instanceof HTMLElement && target.isContentEditable))
    ) {
      return;
    }

    if (e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      void triggerHaptic('medium');
      onMarkKnown(currentEntry.id);
      return;
    }

    if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement && activeEl.closest('header, nav, aside')) {
        return;
      }
      e.preventDefault();
      void triggerHaptic('light');
      setRevealed(true);
      return;
    }

    if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
      const idx = Number(e.key) - 1;
      const opt = previews[idx];
      if (!opt) return;
      e.preventDefault();
      void triggerHaptic('medium');
      void onRateCard(currentEntry.id, opt.grade);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => shortcutRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Compact 3-Column Summary Strip (fits mobile without pushing rating controls offscreen) */}
      <section dir={textDir} className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="rounded-2xl border border-[#E4DCCE] bg-white p-2.5 sm:p-4 dark:border-[#213840] dark:bg-[#132329]">
          <div className="text-[11px] sm:text-xs font-medium leading-snug text-[#52636A] dark:text-[#9BB0B8]">
            {t('މުރާޖަޢާ ޖެހޭ', 'Due Now', lang)}
          </div>
          <div
            dir="ltr"
            className="mt-0.5 sm:mt-1 text-xl sm:text-2xl font-bold text-[#0D6E6E] dark:text-[#2DD4BF]"
          >
            {dueCards.length}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E4DCCE] bg-white p-2.5 sm:p-4 dark:border-[#213840] dark:bg-[#132329]">
          <div className="text-[11px] sm:text-xs font-medium leading-snug text-[#52636A] dark:text-[#9BB0B8]">
            {t('FSRS ކާޑު', 'Active FSRS', lang)}
          </div>
          <div
            dir="ltr"
            className="mt-0.5 sm:mt-1 text-xl sm:text-2xl font-bold text-[#142126] dark:text-[#F1F5F9]"
          >
            {srsCards.length}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E4DCCE] bg-white p-2.5 sm:p-4 dark:border-[#213840] dark:bg-[#132329]">
          <div className="text-[11px] sm:text-xs font-medium leading-snug text-[#52636A] dark:text-[#9BB0B8]">
            {t('އެނގޭ ބަސް', 'Known', lang)}
          </div>
          <div
            dir="ltr"
            className="mt-0.5 sm:mt-1 text-xl sm:text-2xl font-bold text-[#D95D39] dark:text-[#FB923C]"
          >
            {knownIds.length}
          </div>
        </div>
      </section>

      {/* Single-Row Scrollable Sub-tabs */}
      <div
        dir={textDir}
        className="koshaaru-strip-scroll flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:gap-2 sm:pb-0"
      >
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className={`thaana-pill shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3 sm:px-4 py-1.5 sm:py-2 text-center text-[11px] sm:text-xs font-semibold transition ${
            activeTab === 'queue'
              ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
              : 'border border-[#E4DCCE] bg-white text-[#52636A] hover:border-[#0D6E6E]/40 hover:bg-[#FAF7F2] hover:text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/40 dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]'
          }`}
        >
          {t(`ކިއު (${dueCards.length})`, `Queue (${dueCards.length})`, lang)}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('deck')}
          className={`thaana-pill shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3 sm:px-4 py-1.5 sm:py-2 text-center text-[11px] sm:text-xs font-semibold transition ${
            activeTab === 'deck'
              ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
              : 'border border-[#E4DCCE] bg-white text-[#52636A] hover:border-[#0D6E6E]/40 hover:bg-[#FAF7F2] hover:text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/40 dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]'
          }`}
        >
          <span className="sm:hidden">
            {t(`ހުރިހާ (${srsCards.length})`, `All (${srsCards.length})`, lang)}
          </span>
          <span className="hidden sm:inline">
            {t(`ހުރިހާ (${srsCards.length})`, `All Cards (${srsCards.length})`, lang)}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('known')}
          className={`thaana-pill shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3 sm:px-4 py-1.5 sm:py-2 text-center text-[11px] sm:text-xs font-semibold transition ${
            activeTab === 'known'
              ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
              : 'border border-[#E4DCCE] bg-white text-[#52636A] hover:border-[#0D6E6E]/40 hover:bg-[#FAF7F2] hover:text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/40 dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]'
          }`}
        >
          {t(`އެނގޭ (${knownIds.length})`, `Known (${knownIds.length})`, lang)}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('saved')}
          className={`thaana-pill shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3 sm:px-4 py-1.5 sm:py-2 text-center text-[11px] sm:text-xs font-semibold transition ${
            activeTab === 'saved'
              ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
              : 'border border-[#E4DCCE] bg-white text-[#52636A] hover:border-[#0D6E6E]/40 hover:bg-[#FAF7F2] hover:text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/40 dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]'
          }`}
        >
          {t(`ރައްކާ (${bookmarkIds.length})`, `Saved (${bookmarkIds.length})`, lang)}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('decks')}
          className={`thaana-pill shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3 sm:px-4 py-1.5 sm:py-2 text-center text-[11px] sm:text-xs font-semibold transition ${
            activeTab === 'decks'
              ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
              : 'border border-[#E4DCCE] bg-white text-[#52636A] hover:border-[#0D6E6E]/40 hover:bg-[#FAF7F2] hover:text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/40 dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]'
          }`}
        >
          {t(
            `އަމިއްލަ ޑެކް (${customCollections.length})`,
            `Custom Decks (${customCollections.length})`,
            lang
          )}
        </button>
      </div>

      {/* Queue Flashcard */}
      {activeTab === 'queue' && (
        <section>
          {!currentCard || !currentEntry ? (
            <div
              dir={textDir}
              className="rounded-3xl border border-[#E4DCCE] bg-white p-8 text-center dark:border-[#213840] dark:bg-[#132329]"
            >
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h2 className="font-display-thaana mt-3 text-xl font-bold text-[#142126] dark:text-[#F1F5F9]">
                {t('މިވަގުތު މުރާޖަޢާ ކުރަންޖެހޭ ބަހެއް ނެތް!', 'All Caught Up!', lang)}
              </h2>
              <p className="mt-1.5 text-sm text-[#52636A] dark:text-[#9BB0B8]">
                {srsCards.length === 0
                  ? t(
                      'ދުވަހުގެ ބަސްތައް ދަސްކުރައްވައިގެން ނުވަތަ ބަސްފޮތުން ބަހެއް FSRS ތާވަލަށް ލައްވާ.',
                      'Schedule words from Daily Words or the Dictionary Explorer to start spaced repetition.',
                      lang
                    )
                  : t(
                      'ތާވަލުގައިވާ ބަސްތައް ދެން ޖެހޭ ވަގުތު އައުމުން މިތަނަށް ފެންނާނެ.',
                      'Your scheduled cards will appear here when they are due.',
                      lang
                    )}
              </p>
              <button
                type="button"
                onClick={onNavigateDaily}
                className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
              >
                <Sparkles className="h-4 w-4" />
                <span>{t('ދުވަހުގެ ބަސްތަކަށް ދޭ', 'Go to Daily Words', lang)}</span>
              </button>
            </div>
          ) : (
            <div className="rounded-3xl border border-[#E4DCCE] bg-white p-4 sm:p-6 shadow-sm dark:border-[#213840] dark:bg-[#132329]">
              <div
                dir={textDir}
                className="flex items-center justify-between text-xs text-[#52636A] dark:text-[#9BB0B8]"
              >
                <span className="flex items-center gap-1.5">
                  <Brain className="h-4 w-4 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
                  {t('FSRS މުރާޖަޢާ ކާޑު', 'FSRS Review Card', lang)}
                </span>
                <span>
                  {t('ތަޖުރިބާ:', 'Reps:', lang)} {currentCard.reps}
                </span>
              </div>

              <div className="my-4 sm:my-6 text-center">
                <button
                  type="button"
                  dir="rtl"
                  onClick={() => onInspectId(currentEntry.id)}
                  className="font-display-thaana cursor-pointer text-3xl sm:text-5xl font-bold text-[#142126] transition hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]"
                >
                  {currentEntry.headword}
                </button>
                {settings.showRomanization && currentEntry.romanized && (
                  <p
                    className="mt-1.5 sm:mt-2 font-mono text-xs text-[#52636A] dark:text-[#9BB0B8]"
                    dir="ltr"
                  >
                    /{currentEntry.romanized}/
                  </p>
                )}
                <div className="mt-2.5 flex justify-center">
                  <MetadataBadges entry={currentEntry} lang={lang} compact />
                </div>
              </div>

              {!revealed ? (
                <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      void triggerHaptic('light');
                      setRevealed(true);
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-2xl bg-[#0D6E6E] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
                  >
                    <Eye className="h-4 w-4" />
                    <span dir={textDir}>{t('މާނަ ދައްކާ', 'Reveal Meaning', lang)}</span>
                    <kbd
                      dir="ltr"
                      className="hidden sm:inline-block rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10px]"
                    >
                      Space
                    </kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void triggerHaptic('medium');
                      onMarkKnown(currentEntry.id);
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-4 py-2.5 text-xs font-semibold text-[#52636A] transition hover:border-[#D95D39] hover:bg-[#F2ECE1] hover:text-[#142126] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#FB923C] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span dir={textDir}>{t('މި ބަސް އެނގޭ', 'Already Known', lang)}</span>
                    <kbd
                      dir="ltr"
                      className="hidden sm:inline-block rounded border border-current/25 px-1.5 py-0.5 font-mono text-[10px] opacity-75"
                    >
                      K
                    </kbd>
                  </button>
                </div>
              ) : (
                <div className="space-y-4 sm:space-y-5 border-t border-[#E4DCCE]/70 pt-4 sm:pt-5 dark:border-[#213840]">
                  <EnglishSummary
                    entry={currentEntry}
                    showEnglish={settings.showEnglish}
                    compact
                  />
                  <ol dir="rtl" className="space-y-2">
                    {currentEntry.senses.map((sense, idx) => (
                      <li
                        key={idx}
                        className="flex gap-2.5 text-sm sm:text-base text-[#142126] dark:text-[#F1F5F9]"
                      >
                        <span className="mt-1.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F2ECE1] text-[11px] font-bold text-[#0D6E6E] dark:bg-[#182C33] dark:text-[#2DD4BF]">
                          {idx + 1}
                        </span>
                        <SenseText
                          text={sense}
                          currentHeadword={currentEntry.headword}
                          headwordSet={headwordSet}
                          onSelectHeadword={onInspectHeadword}
                        />
                      </li>
                    ))}
                  </ol>

                  <div>
                    <p
                      dir={textDir}
                      className="mb-2 text-center text-xs font-medium text-[#52636A] dark:text-[#9BB0B8]"
                    >
                      {t('ހަނދާން ހުރި މިންވަރު އިޚްތިޔާރުކުރޭ:', 'Rate your recall:', lang)}
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {previews.map((opt, idx) => (
                        <button
                          key={opt.grade}
                          type="button"
                          onClick={() => {
                            void triggerHaptic('medium');
                            void onRateCard(currentEntry.id, opt.grade);
                          }}
                          className={`relative min-h-[56px] cursor-pointer rounded-2xl border p-2.5 sm:p-3 text-center transition active:scale-95 ${
                            GRADE_STYLES[opt.grade] ?? ''
                          }`}
                        >
                          <kbd
                            dir="ltr"
                            className="hidden sm:inline-flex absolute top-1.5 right-1.5 h-4 w-4 items-center justify-center rounded border border-current/25 font-mono text-[10px] opacity-65"
                          >
                            {idx + 1}
                          </kbd>
                          <div dir={textDir} className="text-sm font-bold">
                            {lang === 'en' ? opt.labelEn : opt.labelDv}
                          </div>
                          <div className="mt-0.5 text-[11px] opacity-85">
                            {formatInterval(now, opt.nextDue, lang)}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* All Scheduled Cards */}
      {activeTab === 'deck' && (
        <section dir={textDir} className="space-y-2">
          {srsCards.length === 0 ? (
            <p className="rounded-2xl border border-[#E4DCCE] bg-white p-6 text-center text-sm text-[#52636A] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8]">
              {t('އަދި އެއްވެސް ކާޑެއް ތާވަލަކަށް ލެވިފައެއް ނުވެއެވެ.', 'No SRS cards scheduled yet.', lang)}
            </p>
          ) : (
            srsCards.map((c) => {
              const entry = entriesById[c.entryId];
              const isDue = new Date(c.dueAt).getTime() <= now.getTime();
              return (
                <div
                  key={c.entryId}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#E4DCCE] bg-white p-3.5 dark:border-[#213840] dark:bg-[#132329]"
                >
                  <button
                    type="button"
                    onClick={() => onInspectId(c.entryId)}
                    className="cursor-pointer text-start"
                  >
                    <div className="font-bold text-[#142126] hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]">
                      <span dir="rtl" className="inline-block">
                        {entry?.headword ?? `#${c.entryId}`}
                      </span>
                    </div>
                    <div className="text-xs text-[#52636A] dark:text-[#9BB0B8]">
                      {isDue
                        ? t('މިހާރު މުރާޖަޢާ ކުރަންޖެހޭ', 'Due now', lang)
                        : `${t('ދެން އޮތް މުރާޖަޢާ:', 'Next:', lang)} ${formatInterval(
                            now,
                            new Date(c.dueAt),
                            lang
                          )}`}{' '}
                      · {t('ތަޖުރިބާ:', 'Reps:', lang)} {c.reps}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveSrsCard(c.entryId)}
                    aria-label="Remove card"
                    className="cursor-pointer rounded-xl p-2 text-[#52636A] hover:bg-rose-50 hover:text-rose-600 dark:text-[#9BB0B8] dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })
          )}
        </section>
      )}

      {/* Known Words List */}
      {activeTab === 'known' && (
        <section dir={textDir} className="space-y-3">
          {knownIds.length === 0 ? (
            <p className="rounded-2xl border border-[#E4DCCE] bg-white p-6 text-center text-sm text-[#52636A] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8]">
              {t('އަދި އެނގޭ ބަހެއްގެ ގޮތުގައި ފާހަގަކުރެވިފައެއް ނުވެއެވެ.', 'No words marked as already known yet.', lang)}
            </p>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                {visibleKnownIds.map((id) => {
                  const entry = entriesById[id];
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-[#E4DCCE] bg-white p-3.5 dark:border-[#213840] dark:bg-[#132329]"
                    >
                      <button
                        type="button"
                        dir="rtl"
                        onClick={() => onInspectId(id)}
                        className="cursor-pointer text-start font-bold text-[#142126] hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]"
                      >
                        {entry ? (
                          entry.headword
                        ) : (
                          <span
                            aria-label="Loading word"
                            className="inline-block h-4 w-20 animate-pulse rounded bg-[#E4DCCE]/70 align-middle dark:bg-[#213840]"
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onUnmarkKnown(id)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[#E4DCCE] px-2.5 py-1 text-xs text-[#52636A] hover:border-[#0D6E6E] hover:text-[#0D6E6E] dark:border-[#213840] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF] dark:hover:text-[#2DD4BF]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>{t('އަނބުރާ ލާ', 'Restore', lang)}</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {knownLimit < knownIds.length && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setKnownLimit((prev) => prev + KNOWN_PAGE_SIZE)}
                    className="cursor-pointer rounded-2xl border border-[#E4DCCE] bg-white px-5 py-2 text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:text-[#2DD4BF]"
                  >
                    {t(
                      `އިތުރު ބަސްތައް (${(knownIds.length - knownLimit).toLocaleString()} ބާކީ)`,
                      `Load More (${(knownIds.length - knownLimit).toLocaleString()} left)`,
                      lang
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Saved / Bookmarked Words List */}
      {activeTab === 'saved' && (
        <section dir={textDir} className="space-y-3">
          {bookmarkIds.length === 0 ? (
            <div className="rounded-2xl border border-[#E4DCCE] bg-white p-8 text-center dark:border-[#213840] dark:bg-[#132329]">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/12 text-amber-600 dark:bg-amber-400/15 dark:text-amber-300">
                <Star className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
                {t('އަދި އެއްވެސް ބަހެއް ރައްކާކުރެވިފައެއް ނުވެއެވެ.', 'No bookmarked words yet', lang)}
              </h3>
              <p className="mt-1 text-xs text-[#52636A] dark:text-[#9BB0B8]">
                {t(
                  'ދުވަހުގެ ބަސް، ބަސްފޮތް ނުވަތަ ލިޔުން ކިޔާ ބައިން ★ އަށް ފިތައިގެން ބަސްތައް ރައްކާކުރައްވާ.',
                  'Tap the ★ icon on any word in Daily Words, Dictionary, or Reader to save it here.',
                  lang
                )}
              </p>
            </div>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                {visibleSavedIds.map((id) => {
                  const entry = entriesById[id];
                  const inSrs = srsIdSet.has(id);
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-[#E4DCCE] bg-white p-3.5 dark:border-[#213840] dark:bg-[#132329]"
                    >
                      <button
                        type="button"
                        onClick={() => onInspectId(id)}
                        className="min-w-0 flex-1 cursor-pointer text-start"
                      >
                        <div className="font-bold text-[#142126] hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]">
                          {entry ? (
                            <span dir="rtl" className="inline-block">
                              {entry.headword}
                            </span>
                          ) : (
                            <span
                              aria-label="Loading word"
                              className="inline-block h-4 w-20 animate-pulse rounded bg-[#E4DCCE]/70 align-middle dark:bg-[#213840]"
                            />
                          )}
                        </div>
                        {entry && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#52636A] dark:text-[#9BB0B8]">
                            {settings.showRomanization && entry.romanized && (
                              <span dir="ltr" className="font-mono text-[11px]">
                                /{entry.romanized}/
                              </span>
                            )}
                            {settings.showEnglish && entry.enGloss && (
                              <span dir="ltr" className="truncate text-[11px] font-medium text-[#0D6E6E] dark:text-[#2DD4BF]">
                                {entry.enGloss}
                              </span>
                            )}
                          </div>
                        )}
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5" dir="ltr">
                        {onAddToSrs && (
                          <button
                            type="button"
                            disabled={inSrs}
                            onClick={() => onAddToSrs(id)}
                            title={
                              inSrs
                                ? t('މުރާޖަޢާ ލިސްޓުގައި', 'In Review Queue', lang)
                                : t('މުރާޖަޢާއަށް ލާ', 'Study in FSRS', lang)
                            }
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition ${
                              inSrs
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-[#0D6E6E] text-white hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]'
                            }`}
                          >
                            <BookMarked className="h-3 w-3 shrink-0" />
                            <span dir={textDir}>
                              {inSrs
                                ? t('ލިސްޓުގައި', 'In FSRS', lang)
                                : t('މުރާޖަޢާއަށް', 'Study', lang)}
                            </span>
                          </button>
                        )}
                        {onToggleBookmark && (
                          <button
                            type="button"
                            onClick={() => onToggleBookmark(id)}
                            aria-label={t('ބުކްމާކުން ނަގާ', 'Remove bookmark', lang)}
                            title={t('ބުކްމާކުން ނަގާ', 'Remove bookmark', lang)}
                            className="cursor-pointer rounded-xl border border-amber-400/50 bg-amber-500/10 p-1.5 text-amber-600 transition hover:bg-rose-50 hover:border-rose-300 hover:text-rose-600 dark:border-amber-400/40 dark:bg-amber-400/12 dark:text-amber-300 dark:hover:bg-rose-950/30 dark:hover:text-rose-400"
                          >
                            <Star className="h-3.5 w-3.5 fill-current" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {savedLimit < bookmarkIds.length && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setSavedLimit((prev) => prev + KNOWN_PAGE_SIZE)}
                    className="cursor-pointer rounded-2xl border border-[#E4DCCE] bg-white px-5 py-2 text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:text-[#2DD4BF]"
                  >
                    {t(
                      `އިތުރު ބަސްތައް (${(bookmarkIds.length - savedLimit).toLocaleString()} ބާކީ)`,
                      `Load More (${(bookmarkIds.length - savedLimit).toLocaleString()} left)`,
                      lang
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
      {/* Custom Study Decks Manager (lazy-loaded) */}
      {activeTab === 'decks' && (
        <Suspense
          fallback={
            <div
              aria-busy="true"
              className="space-y-3 rounded-2xl border border-[#E4DCCE] bg-white p-5 dark:border-[#213840] dark:bg-[#132329]"
            >
              <div className="h-8 w-48 animate-pulse rounded-xl bg-[#E4DCCE]/70 dark:bg-[#213840]" />
              <div className="h-28 w-full animate-pulse rounded-2xl bg-[#FAF7F2] dark:bg-[#182C33]" />
            </div>
          }
        >
          <CollectionsManager
            collections={customCollections}
            entriesById={entriesById}
            lang={lang}
            showRomanization={settings.showRomanization}
            showEnglish={settings.showEnglish}
            srsIds={srsIdSet}
            activeDailyDecks={activeDailyDecks}
            onEnsureEntries={onEnsureEntries}
            onCreateCollection={onCreateCollection ?? NOOP}
            onRenameCollection={onRenameCollection ?? NOOP}
            onDeleteCollection={onDeleteCollection ?? NOOP}
            onRemoveWord={onRemoveWordFromCollection ?? NOOP}
            onInspectId={onInspectId}
            onStudyInFsrs={onStudyCollectionInFsrs ?? NOOP}
            onUseInDailyWords={onUseCollectionInDailyWords ?? NOOP}
          />
        </Suspense>
      )}
    </div>
  );
}
