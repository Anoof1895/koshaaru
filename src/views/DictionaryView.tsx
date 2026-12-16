import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  Search,
  Keyboard,
  SlidersHorizontal,
  X,
  Sparkles,
  Languages,
  RefreshCw,
  Dices,
  Compass,
  ChevronDown,
  ChevronUp,
  Star,
  Clock,
  BookOpenText,
} from 'lucide-react';
import type {
  CategoryTag,
  DialectTag,
  DictionaryEntry,
  DictionarySortMode,
  RegisterTag,
  SearchFilters,
  SearchMatchMode,
  SearchResultItem,
  UserSettings,
} from '../types/dictionary.ts';
import type { SearchResponse } from '../hooks/useDictionary.ts';
import type { PassageAnalysisResult } from '../lib/dhivehiMorph.ts';
import type { DictMode } from '../lib/urlState.ts';
import {
  CATEGORY_KEYS,
  CATEGORY_META,
  DIALECT_LABELS,
  REGISTER_LABELS,
  SORT_MODE_LABELS,
  WORDCLASS_LABELS,
  formatBiLabel,
  formatCount,
  getUiDirection,
  t,
} from '../lib/labels.ts';
import {
  THAANA_PRIMARY_CONSONANTS,
  latinToThaanaPhonetic,
} from '../lib/thaana.ts';
import { CategoryIcon } from '../components/CategoryIcon.tsx';
import { DictionaryResultCard } from '../components/DictionaryResultCard.tsx';
import { VirtualThaanaKeyboard } from '../components/VirtualThaanaKeyboard.tsx';

const DhivehiReaderView = lazy(() =>
  import('./DhivehiReaderView.tsx').then((m) => ({
    default: m.DhivehiReaderView,
  }))
);

const EMPTY_SET = new Set<number>();
const NOOP_ID = (_id: number) => {};

export type DictionaryFilterState = Omit<SearchFilters, 'query'>;

export const DEFAULT_DICTIONARY_FILTERS: DictionaryFilterState = {
  matchMode: 'any',
  category: '',
  wordclass: '',
  dialect: '',
  register: '',
  hasFamily: false,
  hasSynonyms: false,
  searchInDefinitions: true,
  sortBy: 'popular',
  randomOrder: false,
  randomSeed: 1,
};

interface Props {
  settings: UserSettings;
  headwordSet: Set<string>;
  categoryCounts?: Record<CategoryTag, number>;
  dictMode?: DictMode;
  onDictModeChange?: (mode: DictMode) => void;
  focusSearchTrigger?: number;
  query?: string;
  onQueryChange?: (next: string) => void;
  filters?: DictionaryFilterState;
  onFiltersChange?: (
    updater:
      | DictionaryFilterState
      | ((prev: DictionaryFilterState) => DictionaryFilterState)
  ) => void;
  externalCategory?: CategoryTag | '';
  onExternalCategoryApplied?: () => void;
  searchFn: (
    filters: SearchFilters,
    offset?: number,
    limit?: number
  ) => Promise<SearchResponse>;
  analyzePassage?: (text: string) => Promise<PassageAnalysisResult>;
  bookmarkIds?: number[];
  bookmarkSet?: Set<number>;
  srsSet?: Set<number>;
  onToggleBookmark?: (entryId: number) => void;
  onAddToSrs?: (entryId: number) => void;
  recentSearches?: string[];
  onRecordRecentSearch?: (query: string) => void;
  onRemoveRecentSearch?: (query: string) => void;
  onClearRecentSearches?: () => void;
  onToggleIme: (enabled: boolean) => void;
  onToggleEnglish: (enabled: boolean) => void;
  onToggleTopicsExpanded?: (expanded: boolean) => void;
  onInspectId: (id: number) => void;
  onInspectHeadword: (hw: string) => void;
  onSurpriseMe: (filters: SearchFilters) => void;
  onShareEntry: (entry: DictionaryEntry) => void;
}

const WORDCLASS_FILTER_KEYS = [
  'ނ',
  'މ',
  'ނއ',
  'ނއނ',
  'އ',
  'ކއ',
  'ގބ',
  'އކ',
  'އތ',
  'unclassified',
];
const DIALECT_FILTER_KEYS: DialectTag[] = [
  'addu',
  'fuvahmulah',
  'huvadhoo',
  'archaic',
  'laamu',
  'lhaviyani',
  'haa',
];
const REGISTER_FILTER_KEYS: RegisterTag[] = ['honorific', 'figurative', 'proverb'];

const MATCH_MODE_OPTIONS: Array<{
  key: SearchMatchMode;
  en: string;
  dv: string;
}> = [
  { key: 'any', en: 'Any Position', dv: 'ކޮންމެ ތަނެއްގައި' },
  { key: 'prefix', en: 'Starts With', dv: 'ފެށޭ ގޮތް' },
  { key: 'suffix', en: 'Ends With / Rhyme', dv: 'ނިމޭ ގޮތް / ޤާފިޔާ' },
];

function createRandomSeed(): number {
  return Math.floor(Math.random() * 0x7ffffffe) + 1;
}

export function DictionaryView({
  settings,
  headwordSet,
  categoryCounts,
  dictMode: controlledDictMode,
  onDictModeChange,
  focusSearchTrigger = 0,
  query: controlledQuery,
  onQueryChange,
  filters: controlledFilters,
  onFiltersChange,
  externalCategory,
  onExternalCategoryApplied,
  searchFn,
  analyzePassage,
  bookmarkIds = [],
  bookmarkSet,
  srsSet,
  onToggleBookmark,
  onAddToSrs,
  recentSearches = [],
  onRecordRecentSearch,
  onRemoveRecentSearch,
  onClearRecentSearches,
  onToggleIme,
  onToggleEnglish,
  onToggleTopicsExpanded,
  onInspectId,
  onInspectHeadword,
  onSurpriseMe,
  onShareEntry,
}: Props) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);
  const [internalDictMode, setInternalDictMode] = useState<DictMode>('search');
  const activeMode: DictMode = controlledDictMode ?? internalDictMode;
  const setActiveMode = (next: DictMode) => {
    if (onDictModeChange) onDictModeChange(next);
    else setInternalDictMode(next);
  };

  const [internalInput, setInternalInput] = useState('');
  const rawInput = controlledQuery !== undefined ? controlledQuery : internalInput;
  const setRawInput = useCallback(
    (next: string | ((prev: string) => string)) => {
      if (onQueryChange) {
        const value = typeof next === 'function' ? next(rawInput) : next;
        onQueryChange(value);
      } else {
        setInternalInput(next);
      }
    },
    [onQueryChange, rawInput]
  );

  const searchInputRef = useRef<HTMLInputElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [stripFade, setStripFade] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const [showKeyboard, setShowKeyboard] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [showBookmarksOnly, setShowBookmarksOnly] = useState(false);
  const [topicsExpanded, setTopicsExpanded] = useState<boolean>(() => {
    try {
      const cached = localStorage.getItem('dhivehi_hub_topics_expanded');
      if (cached === 'false') return false;
      if (cached === 'true') return true;
    } catch {
      // Ignore storage access errors
    }
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return false;
    }
    return settings.topicsExpanded ?? true;
  });

  const handleToggleTopicsExpanded = () => {
    const next = !topicsExpanded;
    setTopicsExpanded(next);
    try {
      localStorage.setItem('dhivehi_hub_topics_expanded', String(next));
    } catch {
      // Ignore storage access errors
    }
    onToggleTopicsExpanded?.(next);
  };

  const [internalFilters, setInternalFilters] = useState<DictionaryFilterState>(
    DEFAULT_DICTIONARY_FILTERS
  );
  const filters = controlledFilters ?? internalFilters;
  const setFilters = useCallback(
    (
      updater:
        | DictionaryFilterState
        | ((prev: DictionaryFilterState) => DictionaryFilterState)
    ) => {
      if (onFiltersChange) {
        onFiltersChange(updater);
      } else {
        setInternalFilters(updater);
      }
    },
    [onFiltersChange]
  );

  useEffect(() => {
    if (externalCategory) {
      setFilters((f) => ({ ...f, category: externalCategory }));
      onExternalCategoryApplied?.();
    }
  }, [externalCategory, onExternalCategoryApplied, setFilters]);

  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<SearchResultItem[]>([]);
  const [entries, setEntries] = useState<DictionaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const searchGenRef = useRef(0);

  const effectiveQuery = rawInput;
  const effectiveSort: DictionarySortMode =
    filters.sortBy ?? (filters.randomOrder ? 'random' : 'popular');
  const bookmarkIdsKey = showBookmarksOnly ? bookmarkIds.join(',') : '';

  const buildActiveSearchFilters = useCallback((): SearchFilters => {
    return {
      ...filters,
      sortBy: effectiveSort,
      randomOrder: effectiveSort === 'random',
      onlyIds: showBookmarksOnly ? bookmarkIds : undefined,
      query: effectiveQuery,
    };
  }, [filters, effectiveSort, showBookmarksOnly, bookmarkIds, effectiveQuery]);

  // Focus search input when global `/` shortcut triggers
  useEffect(() => {
    if (!focusSearchTrigger || activeMode !== 'search') return;
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, [focusSearchTrigger, activeMode]);

  // Progressive Escape handler (no modal open):
  // 1) focused non-empty input -> clear & keep focus
  // 2) focused empty input -> blur
  // 3) unfocused -> close virtual keyboard / filters
  const escStateRef = useRef({
    rawInput: '',
    showKeyboard: false,
    showFilters: false,
  });
  escStateRef.current = { rawInput, showKeyboard, showFilters };

  useEffect(() => {
    if (activeMode !== 'search') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (document.querySelector('[aria-modal="true"]')) return;

      const inputEl = searchInputRef.current;
      const isInputFocused = Boolean(inputEl && document.activeElement === inputEl);

      if (isInputFocused) {
        e.preventDefault();
        if (escStateRef.current.rawInput.length > 0) {
          setRawInput('');
          inputEl?.focus();
        } else {
          inputEl?.blur();
        }
        return;
      }

      if (escStateRef.current.showKeyboard || escStateRef.current.showFilters) {
        e.preventDefault();
        setShowKeyboard(false);
        setShowFilters(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeMode, setRawInput]);

  useEffect(() => {
    if (activeMode !== 'search') return;
    const gen = ++searchGenRef.current;
    setLoadingMore(false);
    const timer = setTimeout(() => {
      setLoading(true);
      searchFn(buildActiveSearchFilters(), 0, 30)
        .then((res) => {
          if (gen !== searchGenRef.current) return;
          setTotal(res.total);
          setItems(res.items);
          setEntries(res.entries);
          setLoading(false);
        })
        .catch(() => {
          if (gen === searchGenRef.current) setLoading(false);
        });
    }, 80);

    return () => {
      clearTimeout(timer);
    };
  }, [activeMode, effectiveQuery, filters, effectiveSort, showBookmarksOnly, bookmarkIdsKey, searchFn, buildActiveSearchFilters]);

  // Record settled searches (>=2 chars & total > 0) after 1200ms
  useEffect(() => {
    if (activeMode !== 'search' || !onRecordRecentSearch) return;
    const trimmed = effectiveQuery.trim();
    if (loading || trimmed.length < 2 || total <= 0) return;
    const timer = window.setTimeout(() => {
      onRecordRecentSearch(trimmed);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [activeMode, effectiveQuery, loading, total, onRecordRecentSearch]);

  const handleLoadMore = async () => {
    const gen = searchGenRef.current;
    setLoadingMore(true);
    try {
      const res = await searchFn(
        buildActiveSearchFilters(),
        entries.length,
        30
      );
      if (gen !== searchGenRef.current) return;
      setItems((prev) => [...prev, ...res.items]);
      setEntries((prev) => [...prev, ...res.entries]);
    } finally {
      if (gen === searchGenRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const handleInputChange = (val: string) => {
    setRawInput(val);
  };

  const handleInspectFromResult = useCallback(
    (id: number) => {
      const trimmed = rawInput.trim();
      if (trimmed.length >= 2 && onRecordRecentSearch) {
        onRecordRecentSearch(trimmed);
      }
      onInspectId(id);
    },
    [rawInput, onRecordRecentSearch, onInspectId]
  );

  const handleToggleCategory = useCallback(
    (cat: CategoryTag) => {
      setFilters((f) => ({
        ...f,
        category: f.category === cat ? '' : cat,
      }));
    },
    [setFilters]
  );

  const handleSelectSortMode = (nextSort: DictionarySortMode) => {
    setFilters((f) => ({
      ...f,
      sortBy: nextSort,
      randomOrder: nextSort === 'random',
      randomSeed: nextSort === 'random' ? createRandomSeed() : f.randomSeed,
    }));
  };

  const handleReshuffle = () => {
    setFilters((f) => ({
      ...f,
      sortBy: 'random',
      randomOrder: true,
      randomSeed: createRandomSeed(),
    }));
  };

  const activeFilterCount =
    (filters.category ? 1 : 0) +
    (filters.matchMode && filters.matchMode !== 'any' ? 1 : 0) +
    (filters.wordclass ? 1 : 0) +
    (filters.dialect ? 1 : 0) +
    (filters.register ? 1 : 0) +
    (filters.hasFamily ? 1 : 0) +
    (filters.hasSynonyms ? 1 : 0) +
    (showBookmarksOnly ? 1 : 0);

  const hasThaanaInput = /[\u0780-\u07BF]/.test(rawInput);
  const hasLatinInput = /[A-Za-z0-9]/.test(rawInput);
  const searchInputDir: 'ltr' | 'rtl' = hasThaanaInput
    ? 'rtl'
    : hasLatinInput || lang === 'en'
    ? 'ltr'
    : 'rtl';
  const phoneticPreview =
    settings.phoneticImeEnabled && hasLatinInput && !hasThaanaInput
      ? latinToThaanaPhonetic(rawInput.trim())
      : '';
  const showTopicsGrid =
    topicsExpanded && !showKeyboard && rawInput.trim().length === 0;

  const updateStripFade = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) {
      setStripFade({ left: false, right: false });
      return;
    }
    if (textDir === 'rtl') {
      const offset = Math.abs(el.scrollLeft);
      setStripFade({
        right: offset > 2,
        left: offset < maxScroll - 2,
      });
    } else {
      setStripFade({
        left: el.scrollLeft > 2,
        right: el.scrollLeft < maxScroll - 2,
      });
    }
  }, [textDir]);

  useEffect(() => {
    if (showTopicsGrid || activeMode !== 'search') return;
    updateStripFade();
    window.addEventListener('resize', updateStripFade);
    return () => window.removeEventListener('resize', updateStripFade);
  }, [showTopicsGrid, activeMode, updateStripFade]);

  const activeCategoryMeta = filters.category
    ? CATEGORY_META[filters.category]
    : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Compact Mode Switcher (Search | Reader) */}
      {analyzePassage && (
        <div
          dir={textDir}
          className="flex items-center justify-between gap-2 rounded-2xl border border-[#E4DCCE] bg-white px-3 py-2 shadow-xs dark:border-[#213840] dark:bg-[#132329]"
        >
          <span className="text-xs font-semibold text-[#52636A] dark:text-[#9BB0B8]">
            {activeMode === 'search'
              ? t('ރަދީފު ބަސްފޮތް', 'Radheef Dictionary', lang)
              : t('ދިވެހި ލިޔުން ކިޔާ ބައި', 'Dhivehi Passage Reader', lang)}
          </span>
          <div
            role="tablist"
            aria-label={t('ބަސްފޮތް މޯޑު', 'Dictionary mode', lang)}
            dir="ltr"
            className="inline-flex items-center rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] p-0.5 dark:border-[#213840] dark:bg-[#0F1E24]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'search'}
              onClick={() => setActiveMode('search')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] px-3 py-1 text-xs font-bold transition ${
                activeMode === 'search'
                  ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                  : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
              }`}
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span dir={textDir}>{t('ބަސްފޮތް', 'Search', lang)}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'reader'}
              onClick={() => setActiveMode('reader')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] px-3 py-1 text-xs font-bold transition ${
                activeMode === 'reader'
                  ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                  : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
              }`}
            >
              <BookOpenText className="h-3.5 w-3.5 shrink-0" />
              <span dir={textDir}>{t('ލިޔުން ކިޔުން', 'Reader', lang)}</span>
            </button>
          </div>
        </div>
      )}

      {activeMode === 'reader' && analyzePassage ? (
        <Suspense
          fallback={
            <div
              aria-busy="true"
              className="space-y-4 rounded-3xl border border-[#E4DCCE] bg-white p-5 dark:border-[#213840] dark:bg-[#132329]"
            >
              <div className="h-6 w-48 animate-pulse rounded-xl bg-[#E4DCCE]/70 dark:bg-[#213840]" />
              <div className="h-32 w-full animate-pulse rounded-2xl bg-[#FAF7F2] dark:bg-[#0F1E24]" />
            </div>
          }
        >
          <DhivehiReaderView
            settings={settings}
            analyzePassage={analyzePassage}
            bookmarkSet={bookmarkSet ?? EMPTY_SET}
            srsSet={srsSet ?? EMPTY_SET}
            onToggleBookmark={onToggleBookmark ?? NOOP_ID}
            onAddToSrs={onAddToSrs ?? NOOP_ID}
            onInspectId={onInspectId}
            onShareEntry={onShareEntry}
          />
        </Suspense>
      ) : (
        <>
          {/* Search Console */}
          <section className="rounded-3xl border border-[#E4DCCE] bg-white p-3.5 sm:p-5 shadow-xs dark:border-[#213840] dark:bg-[#132329]">
            <div className="flex flex-col gap-2.5 sm:gap-3">
              <div
                dir={textDir}
                className="flex items-center gap-2 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1.5 focus-within:border-[#0D6E6E] dark:border-[#213840] dark:bg-[#0B161A] dark:focus-within:border-[#2DD4BF]"
              >
                <Search className="h-5 w-5 shrink-0 text-[#52636A] dark:text-[#9BB0B8]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  dir={searchInputDir}
                  value={rawInput}
                  onChange={(e) => handleInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && onRecordRecentSearch) {
                      const trimmed = rawInput.trim();
                      if (trimmed.length >= 2) {
                        onRecordRecentSearch(trimmed);
                      }
                    }
                  }}
                  placeholder={
                    filters.matchMode === 'suffix'
                      ? t(
                          'ނިމޭ އަކުރު ނުވަތަ ޤާފިޔާ...',
                          'Ending or rhyme (e.g. aa, un)...',
                          lang
                        )
                      : t(
                          'ތާނަ، ލެޓިން، އިނގިރޭސިން ހޯދާ...',
                          'Search Thaana, Latin, EN...',
                          lang
                        )
                  }
                  className={`min-w-0 flex-1 text-ellipsis bg-transparent px-1 py-1.5 text-base text-[#142126] placeholder:text-[#52636A] focus:outline-none dark:text-[#F1F5F9] dark:placeholder:text-[#9BB0B8] ${
                    searchInputDir === 'rtl' ? 'text-right' : 'text-left'
                  }`}
                />
                <div className="flex shrink-0 items-center gap-1">
                  {!rawInput && (
                    <kbd
                      dir="ltr"
                      title={t('ހޯދުމަށް / ފިތާލާ', 'Press / to search', lang)}
                      className="hidden sm:inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-[#E4DCCE] bg-white px-1.5 font-mono text-[11px] font-semibold text-[#52636A] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8]"
                    >
                      /
                    </kbd>
                  )}
                  {rawInput && (
                    <button
                      type="button"
                      onClick={() => setRawInput('')}
                      aria-label="Clear search"
                      className="cursor-pointer rounded-xl p-1.5 text-[#52636A] hover:bg-[#E4DCCE]/50 dark:text-[#9BB0B8] dark:hover:bg-[#182C33]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowKeyboard((v) => !v)}
                    aria-label="Toggle Thaana keyboard"
                    aria-pressed={showKeyboard}
                    className={`cursor-pointer rounded-xl p-2 transition ${
                      showKeyboard
                        ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : 'text-[#52636A] hover:bg-[#F2ECE1] dark:text-[#9BB0B8] dark:hover:bg-[#182C33]'
                    }`}
                  >
                    <Keyboard className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Recent Searches Chips */}
              {rawInput.trim() === '' && recentSearches.length > 0 && (
                <div
                  dir={textDir}
                  className="flex flex-wrap items-center gap-1.5 text-xs"
                >
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
                    <Clock className="h-3 w-3 shrink-0" />
                    <span>{t('ފަހުން ހޯދި:', 'Recent:', lang)}</span>
                  </span>
                  {recentSearches.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center overflow-hidden rounded-full border border-[#E4DCCE] bg-[#FAF7F2] text-xs dark:border-[#213840] dark:bg-[#0F1E24]"
                    >
                      <button
                        type="button"
                        dir="auto"
                        onClick={() => setRawInput(item)}
                        className="cursor-pointer px-2.5 py-0.5 font-medium text-[#142126] transition hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]"
                      >
                        {item}
                      </button>
                      {onRemoveRecentSearch && (
                        <button
                          type="button"
                          onClick={() => onRemoveRecentSearch(item)}
                          aria-label={`Remove ${item}`}
                          className="cursor-pointer px-1.5 py-0.5 text-[#52636A] transition hover:bg-[#E4DCCE]/60 hover:text-rose-600 dark:text-[#9BB0B8] dark:hover:bg-[#213840] dark:hover:text-rose-400"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
                  {onClearRecentSearches && (
                    <button
                      type="button"
                      onClick={onClearRecentSearches}
                      className="cursor-pointer px-1.5 py-0.5 text-[11px] font-semibold text-[#D95D39] hover:underline dark:text-[#FB923C]"
                    >
                      {t('ފޮހެލާ', 'Clear', lang)}
                    </button>
                  )}
                </div>
              )}

          {/* Non-Destructive Live Thaana Phonetic Preview Chip */}
          {phoneticPreview && (
            <div
              dir={textDir}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#0D6E6E]/25 bg-[#0D6E6E]/8 px-3 py-1.5 text-xs dark:border-[#2DD4BF]/30 dark:bg-[#2DD4BF]/10"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 font-semibold text-[#0D6E6E] dark:text-[#2DD4BF]">
                  {t('ތާނަ ލަފުޒު:', 'Thaana preview:', lang)}
                </span>
                <span
                  dir="rtl"
                  className="thaana-pill truncate rounded-lg bg-white px-2.5 text-sm font-bold text-[#142126] shadow-2xs dark:bg-[#132329] dark:text-[#F1F5F9]"
                >
                  {phoneticPreview}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRawInput(phoneticPreview)}
                className="shrink-0 cursor-pointer rounded-lg bg-[#0D6E6E] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
              >
                {t('ތާނައިން ހޯދާ', 'Use Thaana', lang)}
              </button>
            </div>
          )}

          {/* Search Controls Bar */}
          <div
            dir={textDir}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                aria-pressed={settings.phoneticImeEnabled}
                onClick={() => onToggleIme(!settings.phoneticImeEnabled)}
                className={`thaana-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1 text-xs font-semibold transition ${
                  settings.phoneticImeEnabled
                    ? 'border-[#0D6E6E] bg-[#0D6E6E]/12 text-[#0D6E6E] dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                    : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>{t('ތާނަ ޕްރިވިއު', 'Phonetic Preview', lang)}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className={`thaana-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1 text-xs font-semibold transition ${
                  showFilters || activeFilterCount > 0
                    ? 'border-[#D95D39] bg-[#D95D39]/10 text-[#B84524] dark:border-[#FB923C] dark:text-[#FB923C]'
                    : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {t('ފިލްޓަރު', 'Filters', lang)}
                  {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={settings.showEnglish}
                onClick={() => onToggleEnglish(!settings.showEnglish)}
                className={`thaana-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1 text-xs font-semibold transition ${
                  settings.showEnglish
                    ? 'border-[#0D6E6E] bg-[#0D6E6E]/12 text-[#0D6E6E] dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                    : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
                }`}
              >
                <Languages className="h-3.5 w-3.5 shrink-0" />
                <span>{t('އިނގިރޭސި', 'English Gloss', lang)}</span>
              </button>

              {/* Saved / Bookmarked Filter Toggle */}
              {onToggleBookmark && (
                <button
                  type="button"
                  aria-pressed={showBookmarksOnly}
                  onClick={() => setShowBookmarksOnly((v) => !v)}
                  className={`thaana-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1 text-xs font-semibold transition ${
                    showBookmarksOnly
                      ? 'border-amber-400 bg-amber-500/15 text-amber-800 dark:border-amber-400/70 dark:bg-amber-400/20 dark:text-amber-200'
                      : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:border-amber-400/60 dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
                  }`}
                >
                  <Star
                    className={`h-3.5 w-3.5 shrink-0 ${
                      showBookmarksOnly
                        ? 'fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400'
                        : ''
                    }`}
                  />
                  <span>
                    {t(
                      `ރައްކާ (${bookmarkIds.length})`,
                      `Saved (${bookmarkIds.length})`,
                      lang
                    )}
                  </span>
                </button>
              )}

              {/* 3-Way Sort Control (Popular | A–Z / ހ–ޗ | Random) + Inline Reshuffle */}
              <div className="inline-flex items-center gap-1" dir="ltr">
                <div
                  role="group"
                  aria-label={t('ތަރުތީބު', 'Sort order', lang)}
                  className="inline-flex items-center rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] p-0.5 dark:border-[#213840] dark:bg-[#182C33]"
                >
                  {(['popular', 'alpha', 'random'] as DictionarySortMode[]).map((sortKey) => {
                    const active = effectiveSort === sortKey;
                    const isDvAlpha = sortKey === 'alpha' && lang === 'dv';
                    const labelText = formatBiLabel(SORT_MODE_LABELS[sortKey], lang);
                    return (
                      <button
                        key={sortKey}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSelectSortMode(sortKey)}
                        className={`cursor-pointer rounded-[9px] px-2 sm:px-2.5 py-1 font-semibold transition ${
                          isDvAlpha ? 'text-sm leading-snug' : 'text-xs'
                        } ${
                          active
                            ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                            : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                        }`}
                      >
                        <span dir={isDvAlpha ? 'rtl' : textDir}>
                          {labelText}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {effectiveSort === 'random' && (
                  <button
                    type="button"
                    onClick={handleReshuffle}
                    title={t('އަލުން އެކުވެލާ', 'Reshuffle results', lang)}
                    className="thaana-pill inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#0D6E6E] bg-[#0D6E6E] px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-[#095555] dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
                  >
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                    <span dir={textDir}>{t('އަލުން', 'Reshuffle', lang)}</span>
                  </button>
                )}
              </div>

              {/* Surprise Me Button */}
              <button
                type="button"
                onClick={() => onSurpriseMe(buildActiveSearchFilters())}
                className="thaana-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D95D39]/40 bg-[#D95D39]/12 px-2.5 sm:px-3 py-1 text-xs font-semibold text-[#B84524] transition hover:bg-[#D95D39]/20 dark:border-[#FB923C]/40 dark:bg-[#FB923C]/15 dark:text-[#FB923C] dark:hover:bg-[#FB923C]/25"
              >
                <Dices className="h-3.5 w-3.5 shrink-0" />
                <span>{t('އަޖައިބު ބަހެއް', 'Surprise Me', lang)}</span>
              </button>

              {(!filters.matchMode || filters.matchMode === 'any') && (
                <label className="thaana-pill hidden sm:inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1 text-xs font-medium text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]">
                  <input
                    type="checkbox"
                    checked={filters.searchInDefinitions}
                    onChange={(e) =>
                      setFilters((f) => ({
                        ...f,
                        searchInDefinitions: e.target.checked,
                      }))
                    }
                    className="accent-[#0D6E6E]"
                  />
                  <span>
                    {t('މާނައިގެ ތެރެއިން ހޯދާ', 'Search in Definitions', lang)}
                  </span>
                </label>
              )}
            </div>

            <div className="text-xs font-medium text-[#52636A] dark:text-[#9BB0B8]">
              {loading
                ? t('ހޯދަނީ...', 'Searching...', lang)
                : lang === 'en'
                ? formatCount(total, 'result')
                : `${total.toLocaleString()} ނަތީޖާ`}
            </div>
          </div>

          {/* Thaana Quick-Jump Letter Bar (24 primary letters ހ–ޗ, no blank ޱ glyph) */}
          {effectiveSort === 'alpha' && (
            <div
              dir="rtl"
              role="group"
              aria-label={t('އަކުރުން ފެށޭ ބަސްތައް', 'Jump to Thaana letter', lang)}
              className="koshaaru-strip-scroll flex items-center gap-1 overflow-x-auto pb-1.5 pt-0.5"
            >
              {THAANA_PRIMARY_CONSONANTS.map((letter) => {
                const isSelected =
                  rawInput.trim() === letter && filters.matchMode === 'prefix';
                return (
                  <button
                    key={letter}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (isSelected) {
                        setRawInput('');
                        setFilters((f) => ({ ...f, matchMode: 'any' }));
                      } else {
                        setRawInput(letter);
                        setFilters((f) => ({ ...f, matchMode: 'prefix' }));
                      }
                    }}
                    className={`flex h-8 min-w-[2rem] shrink-0 cursor-pointer items-center justify-center rounded-lg border px-1.5 text-sm font-bold leading-normal transition ${
                      isSelected
                        ? 'border-[#0D6E6E] bg-[#0D6E6E] text-white shadow-xs dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E]/60 hover:bg-[var(--bg-surface-hover)] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/60 dark:hover:bg-[#1E3640] dark:hover:text-[#2DD4BF]'
                    }`}
                  >
                    {letter}
                  </button>
                );
              })}
            </div>
          )}

          {/* Active Match Mode / Rhyme Banner when non-default */}
          {filters.matchMode && filters.matchMode !== 'any' && (
            <div
              dir={textDir}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#0D6E6E]/30 bg-[#0D6E6E]/8 px-3.5 py-2 text-xs dark:border-[#2DD4BF]/30 dark:bg-[#2DD4BF]/10"
            >
              <div className="font-medium text-[#0D6E6E] dark:text-[#2DD4BF]">
                {filters.matchMode === 'suffix'
                  ? t(
                      'ޤާފިޔާ / ނިމޭ ގޮތް މޯޑު: ތާނަ ނުވަތަ ލެޓިން ނިމޭ އަކުރު ޖައްސަވާ (މިސާލު: ރާ، ލުން، ކަން، aa، un)',
                      'Rhyme / Ends-With Mode active — try typing an ending like ރާ, ލުން, ކަން, aa, un, mas',
                      lang
                    )
                  : t(
                      'ފެށޭ އަކުރު މޯޑު: ބަސް ފެށޭ ގޮތުން އެކަނި ހޯދަނީ',
                      'Starts-With Mode active — matching headword prefixes only',
                      lang
                    )}
              </div>
              <button
                type="button"
                onClick={() => setFilters((f) => ({ ...f, matchMode: 'any' }))}
                className="cursor-pointer font-semibold text-[#D95D39] hover:underline dark:text-[#FB923C]"
              >
                {t('އާދައިގެ ހޯދުމަށް', 'Switch to Any', lang)}
              </button>
            </div>
          )}

          {/* Facet Filters Panel */}
          {showFilters && (
            <div
              dir={textDir}
              className="grid gap-3 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-3.5 sm:grid-cols-3 dark:border-[#213840] dark:bg-[#0F1E24]"
            >
              {/* Match Position / Rhyme Selector */}
              <div className="sm:col-span-3">
                <label className="mb-1.5 block text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
                  {t('ބަސް ދިމާވާ ގޮތް (ފެށޭ / ނިމޭ / ޤާފިޔާ)', 'Match Position (Prefix / Rhyme Suffix)', lang)}
                </label>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#E4DCCE] bg-white p-1 dark:border-[#213840] dark:bg-[#132329]">
                  {MATCH_MODE_OPTIONS.map((opt) => {
                    const active = (filters.matchMode ?? 'any') === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() =>
                          setFilters((f) => ({ ...f, matchMode: opt.key }))
                        }
                        className={`cursor-pointer rounded-lg px-2 py-1.5 text-xs font-semibold leading-snug transition ${
                          active
                            ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                            : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                        }`}
                      >
                        {t(opt.dv, opt.en, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
                  {t('ބަހުގެ ބައި', 'Wordclass', lang)}
                </label>
                <select
                  dir={textDir}
                  value={filters.wordclass}
                  onChange={(e) =>
                    setFilters((f) => ({ ...f, wordclass: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[#E4DCCE] bg-white px-2.5 py-2 text-xs text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9]"
                >
                  <option value="">{t('ހުރިހާ ބައިތައް', 'All Wordclasses', lang)}</option>
                  {WORDCLASS_FILTER_KEYS.map((wc) => (
                    <option key={wc} value={wc}>
                      {formatBiLabel(WORDCLASS_LABELS[wc], lang)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
                  {t('ބަހުރުވަ / އަޞްލު', 'Dialect / Origin', lang)}
                </label>
                <select
                  dir={textDir}
                  value={filters.dialect}
                  onChange={(e) =>
                    setFilters((f) => ({
                      ...f,
                      dialect: e.target.value as DialectTag | '',
                    }))
                  }
                  className="w-full rounded-xl border border-[#E4DCCE] bg-white px-2.5 py-2 text-xs text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9]"
                >
                  <option value="">{t('ހުރިހާ ބަހުރުވަ', 'All Dialects', lang)}</option>
                  {DIALECT_FILTER_KEYS.map((d) => (
                    <option key={d} value={d}>
                      {formatBiLabel(DIALECT_LABELS[d], lang)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]">
                  {t('ބަސްމަގު / ސްޓައިލް', 'Register', lang)}
                </label>
                <select
                  dir={textDir}
                  value={filters.register}
                  onChange={(e) =>
                    setFilters((f) => ({
                      ...f,
                      register: e.target.value as RegisterTag | '',
                    }))
                  }
                  className="w-full rounded-xl border border-[#E4DCCE] bg-white px-2.5 py-2 text-xs text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9]"
                >
                  <option value="">{t('ހުރިހާ ސްޓައިލެއް', 'All Registers', lang)}</option>
                  {REGISTER_FILTER_KEYS.map((r) => (
                    <option key={r} value={r}>
                      {formatBiLabel(REGISTER_LABELS[r], lang)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
                {(!filters.matchMode || filters.matchMode === 'any') && (
                  <label className="inline-flex sm:hidden cursor-pointer items-center gap-1.5 text-xs text-[#142126] dark:text-[#F1F5F9]">
                    <input
                      type="checkbox"
                      checked={filters.searchInDefinitions}
                      onChange={(e) =>
                        setFilters((f) => ({
                          ...f,
                          searchInDefinitions: e.target.checked,
                        }))
                      }
                      className="accent-[#0D6E6E]"
                    />
                    <span>{t('މާނައިގެ ތެރެއިން ހޯދާ', 'Search in Definitions', lang)}</span>
                  </label>
                )}

                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#142126] dark:text-[#F1F5F9]">
                  <input
                    type="checkbox"
                    checked={filters.hasFamily}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, hasFamily: e.target.checked }))
                    }
                    className="accent-[#0D6E6E]"
                  />
                  <span>{t('މޫދު އާއިލާ ހުރި ބަސްތައް', 'Has Root Family', lang)}</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#142126] dark:text-[#F1F5F9]">
                  <input
                    type="checkbox"
                    checked={filters.hasSynonyms}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, hasSynonyms: e.target.checked }))
                    }
                    className="accent-[#0D6E6E]"
                  />
                  <span>{t('އެއްމާނަ ބަސް ހުރި', 'Has Synonyms', lang)}</span>
                </label>

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowBookmarksOnly(false);
                      setFilters((f) => ({
                        ...f,
                        matchMode: 'any',
                        category: '',
                        wordclass: '',
                        dialect: '',
                        register: '',
                        hasFamily: false,
                        hasSynonyms: false,
                      }));
                    }}
                    className="ms-auto cursor-pointer text-xs font-semibold text-[#D95D39] hover:underline dark:text-[#FB923C]"
                  >
                    {t('ފިލްޓަރުތައް ފޮހެލާ', 'Reset Filters', lang)}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Collapsible Virtual Thaana Keyboard */}
          {showKeyboard && (
            <VirtualThaanaKeyboard
              mode="search"
              lang={lang}
              onChar={(ch) => setRawInput((prev) => prev + ch)}
              onSpace={() => setRawInput((prev) => prev + ' ')}
              onBackspace={() => setRawInput((prev) => prev.slice(0, -1))}
            />
          )}
        </div>
      </section>

      {/* Thematic Maldivian Categories Browse Grid / Strip */}
      <section
        dir={textDir}
        className="rounded-3xl border border-[#E4DCCE] bg-white p-3.5 sm:p-5 shadow-xs dark:border-[#213840] dark:bg-[#132329]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
            <h2 className="text-xs sm:text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
              {t('ދިވެހި މައުޟޫޢުތައް', 'Explore Maldivian Topics', lang)}
            </h2>

            {activeCategoryMeta && (
              <button
                type="button"
                onClick={() => setFilters((f) => ({ ...f, category: '' }))}
                className="thaana-pill inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#0D6E6E] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
              >
                <span>
                  {formatBiLabel(activeCategoryMeta.shortLabel, lang)}
                </span>
                <X className="h-3 w-3 shrink-0" />
              </button>
            )}
          </div>

          {!showKeyboard && rawInput.trim().length === 0 && (
            <button
              type="button"
              onClick={handleToggleTopicsExpanded}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold text-[#52636A] transition hover:bg-[#F2ECE1] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:bg-[#182C33] dark:hover:text-[#F1F5F9]"
            >
              <span>
                {topicsExpanded
                  ? t('ކުރުކޮށްލާ', 'Compact Strip', lang)
                  : t('ގްރިޑް ދައްކާ', 'Show Grid', lang)}
              </span>
              {topicsExpanded ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>
          )}
        </div>

        {showTopicsGrid ? (
          <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-3">
            {CATEGORY_KEYS.map((cat) => {
              const meta = CATEGORY_META[cat];
              const active = filters.category === cat;
              const count = categoryCounts?.[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  dir={textDir}
                  aria-pressed={active}
                  onClick={() => handleToggleCategory(cat)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-start transition ${
                    active
                      ? 'border-[#0D6E6E] bg-[#0D6E6E]/12 text-[#0D6E6E] shadow-xs dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                      : 'border-[#E4DCCE] bg-[#FAF7F2]/80 text-[#142126] hover:border-[#0D6E6E]/50 hover:bg-[#F2ECE1]/60 dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#182C33]'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                      active
                        ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : meta.badgeClass
                    }`}
                  >
                    <CategoryIcon category={cat} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-[13px] font-semibold leading-snug">
                      {formatBiLabel(meta.label, lang)}
                    </div>
                    {typeof count === 'number' && (
                      <div
                        className={`mt-0.5 text-[11px] font-medium leading-tight ${
                          active
                            ? 'text-[#0D6E6E]/90 dark:text-[#2DD4BF]/90'
                            : 'text-[#52636A] dark:text-[#9BB0B8]'
                        }`}
                      >
                        {lang === 'en'
                          ? `${count.toLocaleString()} words`
                          : `${count.toLocaleString()} ލަފުޒު`}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="relative mt-2.5">
            {stripFade.left && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-white to-transparent dark:from-[#132329]"
              />
            )}
            {stripFade.right && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-white to-transparent dark:from-[#132329]"
              />
            )}
            <div
              ref={stripRef}
              onScroll={updateStripFade}
              className="koshaaru-strip-scroll flex items-center gap-1.5 overflow-x-auto pb-2"
            >
              {CATEGORY_KEYS.map((cat) => {
                const meta = CATEGORY_META[cat];
                const active = filters.category === cat;
                const count = categoryCounts?.[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    dir={textDir}
                    aria-pressed={active}
                    onClick={() => handleToggleCategory(cat)}
                    className={`thaana-pill inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                      active
                        ? 'border-[#0D6E6E] bg-[#0D6E6E] text-white dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:border-[#0D6E6E]/50 hover:text-[#142126] dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#182C33] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    <CategoryIcon category={cat} className="h-3.5 w-3.5 shrink-0" />
                    <span>{formatBiLabel(meta.shortLabel, lang)}</span>
                    {typeof count === 'number' && (
                      <span
                        dir="ltr"
                        className="font-mono text-[10px] opacity-80"
                      >
                        {count.toLocaleString()}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Results List */}
      <section className="space-y-3">
        {!loading && entries.length === 0 ? (
          <div
            dir={textDir}
            className="rounded-3xl border border-[#E4DCCE] bg-white p-8 text-center dark:border-[#213840] dark:bg-[#132329]"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F2ECE1] text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]">
              <Search className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
              {t('އެއްވެސް ބަހެއް ނުފެނުނު', 'No matching words found', lang)}
            </h3>
            <p className="mt-1 text-sm text-[#52636A] dark:text-[#9BB0B8]">
              {t(
                'ތިޔަ ހޯއްދެވި ބަހެއް ނުފެނުނު. އެހެން އިބާރާތެއް ނުވަތަ ފިލްޓަރު ބަދަލުކޮށްލައްވާ.',
                'Try another Thaana, Romanized, or English term, or clear active filters.',
                lang
              )}
            </p>
            {(rawInput.trim() || activeFilterCount > 0) && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {rawInput.trim() && (
                  <button
                    type="button"
                    onClick={() => setRawInput('')}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{t('ހޯދުން ފޮހެލާ', 'Clear Search', lang)}</span>
                  </button>
                )}
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowBookmarksOnly(false);
                      setFilters((f) => ({
                        ...f,
                        matchMode: 'any',
                        category: '',
                        wordclass: '',
                        dialect: '',
                        register: '',
                        hasFamily: false,
                        hasSynonyms: false,
                      }));
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-4 py-2 text-xs font-semibold text-[#142126] transition hover:border-[#D95D39] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9]"
                  >
                    <span>{t('ފިލްޓަރުތައް ފޮހެލާ', 'Reset Filters', lang)}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          entries.map((entry, idx) => (
            <DictionaryResultCard
              key={entry.id}
              entry={entry}
              matchMeta={items[idx]}
              lang={lang}
              showRomanization={settings.showRomanization}
              showEnglish={settings.showEnglish}
              headwordSet={headwordSet}
              isBookmarked={Boolean(bookmarkSet?.has(entry.id))}
              onToggleBookmark={onToggleBookmark}
              onInspectId={handleInspectFromResult}
              onInspectHeadword={onInspectHeadword}
              onShareEntry={onShareEntry}
              onToggleCategory={handleToggleCategory}
            />
          ))
        )}

        {entries.length < total && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="cursor-pointer rounded-2xl border border-[#E4DCCE] bg-white px-6 py-2.5 text-sm font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] disabled:opacity-50 dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:text-[#2DD4BF]"
            >
              {loadingMore
                ? t('ލޯޑުވަނީ...', 'Loading...', lang)
                : t(
                    `އިތުރު ބަސްތައް (${(total - entries.length).toLocaleString()} ބާކީ)`,
                    `Load More (${(total - entries.length).toLocaleString()} left)`,
                    lang
                  )}
            </button>
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
