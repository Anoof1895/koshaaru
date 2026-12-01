import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Search,
  Keyboard,
  SlidersHorizontal,
  X,
  Sparkles,
  Languages,
  Shuffle,
  RefreshCw,
  Dices,
  Compass,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  CategoryTag,
  DialectTag,
  DictionaryEntry,
  RegisterTag,
  SearchFilters,
  SearchMatchMode,
  SearchResultItem,
  UserSettings,
} from '../types/dictionary.ts';
import type { SearchResponse } from '../hooks/useDictionary.ts';
import {
  CATEGORY_KEYS,
  CATEGORY_META,
  DIALECT_LABELS,
  REGISTER_LABELS,
  WORDCLASS_LABELS,
  formatBiLabel,
  formatCount,
  getUiDirection,
  t,
} from '../lib/labels.ts';
import { latinToThaanaPhonetic } from '../lib/thaana.ts';
import { CategoryIcon } from '../components/CategoryIcon.tsx';
import { DictionaryResultCard } from '../components/DictionaryResultCard.tsx';
import { VirtualThaanaKeyboard } from '../components/VirtualThaanaKeyboard.tsx';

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
  randomOrder: false,
  randomSeed: 1,
};

interface Props {
  settings: UserSettings;
  headwordSet: Set<string>;
  categoryCounts?: Record<CategoryTag, number>;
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
  query: controlledQuery,
  onQueryChange,
  filters: controlledFilters,
  onFiltersChange,
  externalCategory,
  onExternalCategoryApplied,
  searchFn,
  onToggleIme,
  onToggleEnglish,
  onToggleTopicsExpanded,
  onInspectId,
  onInspectHeadword,
  onSurpriseMe,
  onShareEntry,
}: Props) {
  const lang = settings.uiLanguage;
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

  const [showKeyboard, setShowKeyboard] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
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

  useEffect(() => {
    const gen = ++searchGenRef.current;
    setLoadingMore(false);
    const timer = setTimeout(() => {
      setLoading(true);
      searchFn({ ...filters, query: effectiveQuery }, 0, 30)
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
  }, [effectiveQuery, filters, searchFn]);

  const handleLoadMore = async () => {
    const gen = searchGenRef.current;
    setLoadingMore(true);
    try {
      const res = await searchFn(
        { ...filters, query: effectiveQuery },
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

  const handleToggleCategory = useCallback(
    (cat: CategoryTag) => {
      setFilters((f) => ({
        ...f,
        category: f.category === cat ? '' : cat,
      }));
    },
    [setFilters]
  );

  const handleToggleRandomOrder = () => {
    setFilters((f) => ({
      ...f,
      randomOrder: !f.randomOrder,
      randomSeed: !f.randomOrder ? createRandomSeed() : f.randomSeed,
    }));
  };

  const handleReshuffle = () => {
    setFilters((f) => ({
      ...f,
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
    (filters.hasSynonyms ? 1 : 0);

  const textDir = getUiDirection(lang);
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

  const activeCategoryMeta = filters.category
    ? CATEGORY_META[filters.category]
    : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Search Console */}
      <section className="rounded-3xl border border-[#E4DCCE] bg-white p-3.5 sm:p-5 shadow-xs dark:border-[#213840] dark:bg-[#132329]">
        <div className="flex flex-col gap-2.5 sm:gap-3">
          <div
            dir={textDir}
            className="flex items-center gap-2 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1.5 focus-within:border-[#0D6E6E] dark:border-[#213840] dark:bg-[#0B161A] dark:focus-within:border-[#2DD4BF]"
          >
            <Search className="h-5 w-5 shrink-0 text-[#52636A] dark:text-[#9BB0B8]" />
            <input
              type="text"
              dir={searchInputDir}
              value={rawInput}
              onChange={(e) => handleInputChange(e.target.value)}
              placeholder={
                filters.matchMode === 'suffix'
                  ? t(
                      'ނިމޭ އަކުރު ނުވަތަ ޤާފިޔާ...',
                      'Ending or rhyme (e.g. aa, un)...',
                      lang
                    )
                  : t(
                      'ތާނަ، ލެޓިން، އިނގިރޭސިން ހޯދާ...',
                      'Search Thaana, Latin, English...',
                      lang
                    )
              }
              className={`min-w-0 flex-1 text-ellipsis bg-transparent px-1 py-1.5 text-base text-[#142126] placeholder:text-[#52636A] focus:outline-none dark:text-[#F1F5F9] dark:placeholder:text-[#9BB0B8] ${
                searchInputDir === 'rtl' ? 'text-right' : 'text-left'
              }`}
            />
            <div className="flex shrink-0 items-center gap-1">
              {rawInput && (
                <button
                  type="button"
                  onClick={() => setRawInput('')}
                  aria-label="Clear search"
                  className="cursor-pointer rounded-xl p-1.5 text-[#52636A] hover:bg-[#E4DCCE]/50 dark:text-[#9BB0B8]"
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
                className="shrink-0 cursor-pointer rounded-lg bg-[#0D6E6E] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A]"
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

              {/* Random Shuffle Toggle + Reshuffle */}
              <div className="inline-flex items-center">
                <button
                  type="button"
                  aria-pressed={Boolean(filters.randomOrder)}
                  onClick={handleToggleRandomOrder}
                  className={`thaana-pill inline-flex cursor-pointer items-center gap-1.5 border px-2.5 sm:px-3 py-1 text-xs font-semibold transition ${
                    filters.randomOrder
                      ? 'rounded-s-xl border-[#0D6E6E] bg-[#0D6E6E]/12 text-[#0D6E6E] dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                      : 'rounded-xl border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:border-[#0D6E6E]/50 dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
                  }`}
                >
                  <Shuffle className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('ރެންޑަމް', 'Random', lang)}</span>
                </button>
                {filters.randomOrder && (
                  <button
                    type="button"
                    onClick={handleReshuffle}
                    title={t('އަލުން އެކުވެލާ', 'Reshuffle results', lang)}
                    className="thaana-pill inline-flex cursor-pointer items-center gap-1 rounded-e-xl border border-s-0 border-[#0D6E6E] bg-[#0D6E6E] px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-[#095555] dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A]"
                  >
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('އަލުން', 'Reshuffle', lang)}</span>
                  </button>
                )}
              </div>

              {/* Surprise Me Button */}
              <button
                type="button"
                onClick={() => onSurpriseMe({ ...filters, query: effectiveQuery })}
                className="thaana-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D95D39]/40 bg-[#D95D39]/12 px-2.5 sm:px-3 py-1 text-xs font-semibold text-[#B84524] transition hover:bg-[#D95D39]/20 dark:border-[#FB923C]/40 dark:bg-[#FB923C]/15 dark:text-[#FB923C]"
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
                    onClick={() =>
                      setFilters((f) => ({
                        ...f,
                        matchMode: 'any',
                        category: '',
                        wordclass: '',
                        dialect: '',
                        register: '',
                        hasFamily: false,
                        hasSynonyms: false,
                      }))
                    }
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
                className="thaana-pill inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#0D6E6E] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A]"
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
                      : 'border-[#E4DCCE] bg-[#FAF7F2]/80 text-[#142126] hover:border-[#0D6E6E]/50 hover:bg-[#F2ECE1]/60 dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50'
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
          <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1">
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
                      : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:border-[#0D6E6E]/50 hover:text-[#142126] dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#9BB0B8]'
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
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{t('ހޯދުން ފޮހެލާ', 'Clear Search', lang)}</span>
                  </button>
                )}
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((f) => ({
                        ...f,
                        matchMode: 'any',
                        category: '',
                        wordclass: '',
                        dialect: '',
                        register: '',
                        hasFamily: false,
                        hasSynonyms: false,
                      }))
                    }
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
              onInspectId={onInspectId}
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
              className="cursor-pointer rounded-2xl border border-[#E4DCCE] bg-white px-6 py-2.5 text-sm font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] disabled:opacity-50 dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9]"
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
    </div>
  );
}
