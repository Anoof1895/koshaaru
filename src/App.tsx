import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { App as CapApp } from '@capacitor/app';
import {
  BookOpen,
  Search,
  Gamepad2,
  Brain,
  Settings,
  Sun,
  Moon,
  Languages,
  RefreshCw,
  Trophy,
  X,
} from 'lucide-react';
import {
  isNativePlatform,
  resolveBackButtonAction,
  syncNativeStatusBar,
  triggerHaptic,
} from './lib/native.ts';
import {
  applyDownloadedOtaBundle,
  checkForOtaUpdate,
  notifyOtaAppReady,
} from './lib/otaUpdater.ts';
import { ensureCorpusCached } from './lib/corpusCache.ts';
import type {
  CategoryTag,
  DailyTarget,
  DeckKey,
  DictionaryEntry,
  SearchFilters,
  UserSettings,
} from './types/dictionary.ts';
import {
  useDictionary,
  type EntryDetailPayload,
} from './hooks/useDictionary.ts';
import {
  DEFAULT_SETTINGS,
  deleteSrsCard,
  getAllBookmarks,
  getAllKnownWords,
  getAllSrsCards,
  getCustomCollections,
  getDailyProgress,
  getRecentSearches,
  getSettings,
  markWordKnown,
  putSrsCard,
  recordRecentSearch,
  recordStudyActivity,
  saveCustomCollections,
  saveDailyProgress,
  saveRecentSearches,
  saveSettings,
  toggleBookmark,
  unmarkWordKnown,
  type BookmarkRecord,
} from './storage/db.ts';
import {
  createCollection,
  decodeSharedDeckParam,
  deleteCollection,
  removeWordFromCollection,
  renameCollection,
  toggleWordInCollection,
  type CustomCollection,
  type SharedDeckPayload,
} from './lib/collections.ts';
import {
  applySrsRating,
  createNewSrsCard,
  type Grade,
  type StoredSrsCard,
} from './lib/fsrs.ts';
import {
  buildActiveCandidatePool,
  ensureDailyAssignments,
  pickReplacementWordId,
  toggleActiveDeckSmart,
  type DailyProgressState,
} from './lib/dailyQueue.ts';
import { getMaleDateKey, getPreviousDateKey } from './lib/date.ts';
import {
  UI_LANGUAGE_OPTIONS,
  customToDeckKey,
  getUiDirection,
  nextUiLanguage,
  t,
} from './lib/labels.ts';
import {
  parseUrlState,
  syncBrowserUrl,
  type DictMode,
  type GameTab,
  type NavTab,
} from './lib/urlState.ts';
import { DailyWordsView } from './views/DailyWordsView.tsx';
import { ScrollToTopButton } from './components/ScrollToTopButton.tsx';
import type { DictionaryFilterState } from './views/DictionaryView.tsx';

const DictionaryView = lazy(() =>
  import('./views/DictionaryView.tsx').then((m) => ({
    default: m.DictionaryView,
  }))
);
const GamesView = lazy(() =>
  import('./views/GamesView.tsx').then((m) => ({ default: m.GamesView }))
);
const ReviewView = lazy(() =>
  import('./views/ReviewView.tsx').then((m) => ({ default: m.ReviewView }))
);
const WordInspectorDrawer = lazy(() =>
  import('./components/WordInspectorDrawer.tsx').then((m) => ({
    default: m.WordInspectorDrawer,
  }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal.tsx').then((m) => ({
    default: m.SettingsModal,
  }))
);
const ShareWordCardModal = lazy(() =>
  import('./components/ShareWordCardModal.tsx').then((m) => ({
    default: m.ShareWordCardModal,
  }))
);
const ProgressModal = lazy(() =>
  import('./components/ProgressModal.tsx').then((m) => ({
    default: m.ProgressModal,
  }))
);
const SharedDeckImportModal = lazy(() =>
  import('./components/CollectionsManager.tsx').then((m) => ({
    default: m.SharedDeckImportModal,
  }))
);

const INITIAL_DICT_FILTERS: DictionaryFilterState = {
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

function ViewSuspenseFallback() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-32 animate-pulse rounded-3xl border border-[#E4DCCE] bg-white/80 dark:border-[#213840] dark:bg-[#132329]/80" />
      <div className="h-56 animate-pulse rounded-3xl border border-[#E4DCCE] bg-white/60 dark:border-[#213840] dark:bg-[#132329]/60" />
    </div>
  );
}

export function App() {
  const {
    ready,
    error,
    report,
    gamePools,
    headwordSet,
    search,
    getEntries,
    getEntryDetail,
    getRandomEntryDetail,
    getByHeadword,
    checkWordleGuess,
    autocomplete,
    analyzePassage,
    getPathfinderPuzzle,
    getPathfinderStep,
    getWordWebData,
    getSpellingBeeHive,
  } = useDictionary();

  const initialUrl = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseUrlState(window.location.search)
        : {
            tab: 'daily' as NavTab,
            word: null,
            q: '',
            cat: '' as CategoryTag | '',
            game: 'wordle' as GameTab,
            mode: 'search' as DictMode,
            deck: null as string | null,
          },
    []
  );

  const [tab, setTab] = useState<NavTab>(initialUrl.tab);
  const [gameTab, setGameTab] = useState<GameTab>(initialUrl.game);
  const [dictMode, setDictMode] = useState<DictMode>(initialUrl.mode);
  const [focusSearchTrigger, setFocusSearchTrigger] = useState(0);
  const [dictQuery, setDictQuery] = useState<string>(initialUrl.q);
  const [dictFilters, setDictFilters] = useState<DictionaryFilterState>(() => ({
    ...INITIAL_DICT_FILTERS,
    category: initialUrl.cat,
  }));

  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [srsCards, setSrsCards] = useState<StoredSrsCard[]>([]);
  const [knownIds, setKnownIds] = useState<number[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [customCollections, setCustomCollections] = useState<CustomCollection[]>(
    []
  );
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [dailyProgress, setDailyProgress] = useState<DailyProgressState | null>(null);
  const [dailyEntries, setDailyEntries] = useState<DictionaryEntry[]>([]);
  const [dailyEntriesReady, setDailyEntriesReady] = useState(false);
  const [entriesById, setEntriesById] = useState<Record<number, DictionaryEntry>>({});
  const entriesByIdRef = useRef<Record<number, DictionaryEntry>>({});
  const inFlightEntryIdsRef = useRef<Set<number>>(new Set());
  const [userDataLoaded, setUserDataLoaded] = useState(false);

  // Periodic tick to keep FSRS dueCount badge fresh on focus & 60s interval
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Inspector Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inspectorTrail, setInspectorTrail] = useState<number[]>([]);
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [inspectorDetail, setInspectorDetail] = useState<EntryDetailPayload | null>(null);
  const [lastRandomFilters, setLastRandomFilters] = useState<SearchFilters | null>(null);

  // Share Word Card Modal state
  const [shareEntry, setShareEntry] = useState<DictionaryEntry | null>(null);

  // Progress & Mastery Dashboard Modal state
  const [progressOpen, setProgressOpen] = useState(false);

  // Shared ?deck= Import Modal state
  const [sharedDeckPayload, setSharedDeckPayload] =
    useState<SharedDeckPayload | null>(() =>
      initialUrl.deck ? decodeSharedDeckParam(initialUrl.deck) : null
    );
  const [sharedDeckEntries, setSharedDeckEntries] = useState<DictionaryEntry[]>(
    []
  );
  const [sharedDeckLoading, setSharedDeckLoading] = useState(false);
  const [focusDecksTrigger, setFocusDecksTrigger] = useState(0);

  // Settings Modal state
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Pending OTA update state (populated when a native bundle finishes downloading)
  const [pendingOtaUpdate, setPendingOtaUpdate] = useState<{
    version: string;
    bundleId: string;
  } | null>(null);
  const [otaBannerDismissed, setOtaBannerDismissed] = useState(false);

  const pendingDeepLinkWordRef = useRef<number | null>(initialUrl.word);
  const activeWordIdRef = useRef<number | null>(initialUrl.word);
  const tabRef = useRef<NavTab>(tab);
  const gameTabRef = useRef<GameTab>(gameTab);
  const dictModeRef = useRef<DictMode>(dictMode);
  const dictQueryRef = useRef<string>(dictQuery);
  const dictCatRef = useRef<CategoryTag | ''>(dictFilters.category ?? '');
  tabRef.current = tab;
  gameTabRef.current = gameTab;
  dictModeRef.current = dictMode;
  dictQueryRef.current = dictQuery;
  dictCatRef.current = dictFilters.category ?? '';
  entriesByIdRef.current = entriesById;

  const pushUrl = useCallback(
    (
      overrides: Partial<{
        tab: NavTab;
        word: number | null;
        q: string;
        cat: CategoryTag | '';
        game: GameTab;
        mode: DictMode;
        deck: string | null;
      }> = {}
    ) => {
      syncBrowserUrl(
        {
          tab: overrides.tab ?? tabRef.current,
          word: overrides.word !== undefined ? overrides.word : activeWordIdRef.current,
          q: overrides.q ?? dictQueryRef.current,
          cat: overrides.cat !== undefined ? overrides.cat : dictCatRef.current,
          game: overrides.game ?? gameTabRef.current,
          mode: overrides.mode ?? dictModeRef.current,
          deck: overrides.deck ?? null,
        },
        'push'
      );
    },
    []
  );

  const replaceUrl = useCallback(
    (
      overrides: Partial<{
        tab: NavTab;
        word: number | null;
        q: string;
        cat: CategoryTag | '';
        game: GameTab;
        mode: DictMode;
        deck: string | null;
      }> = {}
    ) => {
      syncBrowserUrl(
        {
          tab: overrides.tab ?? tabRef.current,
          word: overrides.word !== undefined ? overrides.word : activeWordIdRef.current,
          q: overrides.q ?? dictQueryRef.current,
          cat: overrides.cat !== undefined ? overrides.cat : dictCatRef.current,
          game: overrides.game ?? gameTabRef.current,
          mode: overrides.mode ?? dictModeRef.current,
          deck: overrides.deck ?? null,
        },
        'replace'
      );
    },
    []
  );

  const scrollToTopSmooth = useCallback(() => {
    void triggerHaptic('light');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSelectNavTab = useCallback(
    (nextTab: NavTab) => {
      if (tab === nextTab) {
        scrollToTopSmooth();
      } else {
        void triggerHaptic('light');
        setTab(nextTab);
        pushUrl({ tab: nextTab });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [tab, scrollToTopSmooth, pushUrl]
  );

  const handleSelectGameTab = useCallback(
    (nextGame: GameTab) => {
      setGameTab(nextGame);
      pushUrl({ tab: 'games', game: nextGame });
    },
    [pushUrl]
  );

  const handleDictModeChange = useCallback(
    (nextMode: DictMode) => {
      setDictMode(nextMode);
      pushUrl({ tab: 'dictionary', mode: nextMode });
    },
    [pushUrl]
  );

  const handleDictQueryChange = useCallback(
    (nextQ: string) => {
      setDictQuery(nextQ);
      replaceUrl({ tab: 'dictionary', q: nextQ });
    },
    [replaceUrl]
  );

  const handleDictFiltersChange = useCallback(
    (
      updater:
        | DictionaryFilterState
        | ((prev: DictionaryFilterState) => DictionaryFilterState)
    ) => {
      setDictFilters((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (next.category !== prev.category) {
          replaceUrl({ tab: 'dictionary', cat: next.category ?? '' });
        }
        return next;
      });
    },
    [replaceUrl]
  );

  // Refresh dueCount on window/tab focus + 60s interval
  useEffect(() => {
    const refreshTick = () => setNowTick(Date.now());
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshTick();
    };
    const interval = window.setInterval(refreshTick, 60_000);
    window.addEventListener('focus', refreshTick);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshTick);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const lang = settings.uiLanguage;
  const dateKey = getMaleDateKey();

  const loadUserPersistence = useCallback(async () => {
    const [
      loadedSettings,
      loadedCards,
      loadedKnown,
      loadedDaily,
      loadedBookmarks,
      loadedRecent,
      loadedCollections,
    ] = await Promise.all([
      getSettings(),
      getAllSrsCards(),
      getAllKnownWords(),
      getDailyProgress(),
      getAllBookmarks(),
      getRecentSearches(),
      getCustomCollections(),
    ]);
    setSettings(loadedSettings);
    setSrsCards(loadedCards);
    setKnownIds(loadedKnown.map((k) => k.entryId));
    setDailyProgress(loadedDaily);
    setBookmarks(loadedBookmarks);
    setRecentSearches(loadedRecent);
    setCustomCollections(loadedCollections);
    setUserDataLoaded(true);
  }, []);

  useEffect(() => {
    loadUserPersistence();
  }, [loadUserPersistence]);

  // Warm up native CacheStorage corpus mirror on Capacitor Android so future
  // code-only OTA updates (~200 KB) stay 100% offline-safe without duplicating Web PWA cache.
  useEffect(() => {
    if (!isNativePlatform() || !report) return;
    const corpusKey = report.corpusHash ?? report.generatedAt;
    if (!corpusKey) return;
    const timer = window.setTimeout(() => {
      void ensureCorpusCached(corpusKey);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [report]);

  // Notify CapacitorUpdater immediately on boot so valid bundles never auto-rollback,
  // and run a silent OTA manifest check shortly after startup on native builds.
  useEffect(() => {
    void notifyOtaAppReady();
    if (!isNativePlatform()) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void checkForOtaUpdate().then((res) => {
        if (!cancelled && res.status === 'downloaded' && res.bundleId && res.latestVersion) {
          setPendingOtaUpdate({
            version: res.latestVersion,
            bundleId: res.bundleId,
          });
        }
      });
    }, 3000);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Apply theme class to <html> and sync native Android Status Bar
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    void syncNativeStatusBar(settings.theme);
  }, [settings.theme]);

  // Android Hardware Back Button handler:
  // Closes open modal / WordInspectorDrawer first, then navigates to Daily, before exiting app
  const backStateRef = useRef({
    hasShareModal: false,
    hasSharedDeckModal: false,
    hasProgressModal: false,
    hasSettingsModal: false,
    hasInspectorDrawer: false,
    activeTab: 'daily' as NavTab,
  });
  backStateRef.current = {
    hasShareModal: shareEntry !== null,
    hasSharedDeckModal: sharedDeckPayload !== null,
    hasProgressModal: progressOpen,
    hasSettingsModal: settingsOpen,
    hasInspectorDrawer: drawerOpen,
    activeTab: tab,
  };

  useEffect(() => {
    if (!isNativePlatform()) return;

    const listenerPromise = CapApp.addListener('backButton', () => {
      const action = resolveBackButtonAction(backStateRef.current);
      switch (action) {
        case 'close-share':
          setShareEntry(null);
          break;
        case 'close-shared-deck':
          setSharedDeckPayload(null);
          setSharedDeckEntries([]);
          replaceUrl({ deck: null });
          break;
        case 'close-progress':
          setProgressOpen(false);
          break;
        case 'close-settings':
          setSettingsOpen(false);
          break;
        case 'close-drawer':
          activeWordIdRef.current = null;
          setDrawerOpen(false);
          setInspectorTrail([]);
          replaceUrl({ word: null });
          break;
        case 'navigate-daily':
          setTab('daily');
          replaceUrl({ tab: 'daily' });
          break;
        case 'exit-app':
          void CapApp.exitApp();
          break;
      }
    });

    return () => {
      void listenerPromise.then((handle) => handle.remove());
    };
  }, [replaceUrl]);

  // Keep document shell direction stationary (ltr) while updating lang and title
  useEffect(() => {
    const root = document.documentElement;
    root.dir = 'ltr';
    root.lang = lang === 'en' ? 'en' : 'dv';
    document.title = lang === 'en' ? 'Koshaaru' : 'ކޮށާރު';
  }, [lang]);

  // Global `/` shortcut: focus Dictionary search input unless in editable input, modal, or Games tab
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (tabRef.current === 'games') return;

      const isEditable = (el: EventTarget | Element | null): boolean => {
        if (!(el instanceof Element)) return false;
        if (el instanceof HTMLElement && el.isContentEditable) return true;
        const tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      };

      if (isEditable(e.target) || isEditable(document.activeElement)) return;

      e.preventDefault();
      if (tabRef.current !== 'dictionary' || dictModeRef.current !== 'search') {
        setTab('dictionary');
        setDictMode('search');
        pushUrl({ tab: 'dictionary', mode: 'search' });
      }
      setFocusSearchTrigger((n) => n + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pushUrl]);

  const knownSet = useMemo(() => new Set(knownIds), [knownIds]);
  const srsSet = useMemo(() => new Set(srsCards.map((c) => c.entryId)), [srsCards]);
  const bookmarkIds = useMemo(() => bookmarks.map((b) => b.entryId), [bookmarks]);
  const bookmarkSet = useMemo(() => new Set(bookmarkIds), [bookmarkIds]);

  const handleToggleBookmark = useCallback(async (entryId: number) => {
    void triggerHaptic('light');
    const next = await toggleBookmark(entryId);
    setBookmarks(next);
  }, []);

  const handleRecordRecentSearch = useCallback(async (query: string) => {
    const next = await recordRecentSearch(query);
    setRecentSearches(next);
  }, []);

  const handleRemoveRecentSearch = useCallback(async (query: string) => {
    const lower = query.trim().toLowerCase();
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item.trim().toLowerCase() !== lower);
      void saveRecentSearches(next);
      return next;
    });
  }, []);

  const handleClearRecentSearches = useCallback(async () => {
    setRecentSearches([]);
    await saveRecentSearches([]);
  }, []);

  const handleLogActivity = useCallback((delta = 1) => {
    void recordStudyActivity(getMaleDateKey(), delta);
  }, []);

  const persistCollections = useCallback((next: CustomCollection[]) => {
    setCustomCollections(next);
    void saveCustomCollections(next);
  }, []);

  const handleCreateCollection = useCallback(
    (name: string, description?: string) => {
      setCustomCollections((prev) => {
        const { collections: next } = createCollection(prev, name, [], description);
        void saveCustomCollections(next);
        return next;
      });
    },
    []
  );

  const handleRenameCollection = useCallback(
    (id: string, name: string, description?: string) => {
      setCustomCollections((prev) => {
        const next = renameCollection(prev, id, name, description);
        void saveCustomCollections(next);
        return next;
      });
    },
    []
  );

  const handleToggleWordInCollection = useCallback(
    (collectionId: string, entryId: number) => {
      setCustomCollections((prev) => {
        const next = toggleWordInCollection(prev, collectionId, entryId);
        void saveCustomCollections(next);
        return next;
      });
    },
    []
  );

  const handleCreateCollectionAndAdd = useCallback(
    (name: string, entryId: number) => {
      setCustomCollections((prev) => {
        const { collections: next } = createCollection(prev, name, [entryId]);
        void saveCustomCollections(next);
        return next;
      });
    },
    []
  );

  const handleRemoveWordFromCollection = useCallback(
    (collectionId: string, entryId: number) => {
      setCustomCollections((prev) => {
        const next = removeWordFromCollection(prev, collectionId, entryId);
        void saveCustomCollections(next);
        return next;
      });
    },
    []
  );
  const srsCardIdsKey = useMemo(
    () =>
      srsCards
        .map((c) => c.entryId)
        .sort((a, b) => a - b)
        .join(','),
    [srsCards]
  );

  // Fetch ONLY entry IDs not yet cached in entriesByIdRef (deduped against in-flight fetches)
  const ensureEntriesLoaded = useCallback(
    async (ids: number[]): Promise<Record<number, DictionaryEntry>> => {
      const missing = Array.from(
        new Set(
          ids.filter(
            (id) =>
              !entriesByIdRef.current[id] && !inFlightEntryIdsRef.current.has(id)
          )
        )
      );
      if (missing.length === 0) return entriesByIdRef.current;

      for (const id of missing) inFlightEntryIdsRef.current.add(id);
      try {
        const loaded = await getEntries(missing);
        if (loaded.length > 0) {
          const patch: Record<number, DictionaryEntry> = {};
          for (const e of loaded) patch[e.id] = e;
          entriesByIdRef.current = { ...entriesByIdRef.current, ...patch };
          setEntriesById((prev) => ({ ...prev, ...patch }));
        }
      } finally {
        for (const id of missing) inFlightEntryIdsRef.current.delete(id);
      }
      return entriesByIdRef.current;
    },
    [getEntries]
  );

  const ensureEntriesForCollections = useCallback(
    async (ids: number[]): Promise<DictionaryEntry[]> => {
      const cache = await ensureEntriesLoaded(ids);
      return ids
        .map((id) => cache[id])
        .filter((e): e is DictionaryEntry => Boolean(e));
    },
    [ensureEntriesLoaded]
  );

  // 1. Daily assignments & visible daily + root-family metadata ONLY
  useEffect(() => {
    if (!ready || !gamePools || !userDataLoaded) return;

    const pool = buildActiveCandidatePool(
      gamePools,
      settings.activeDecks,
      customCollections
    );
    const updated = ensureDailyAssignments(
      dailyProgress,
      dateKey,
      settings.dailyTarget,
      pool,
      knownSet,
      srsSet
    );

    const changed =
      !dailyProgress ||
      dailyProgress.dateKey !== updated.dateKey ||
      dailyProgress.assignedIds.join(',') !== updated.assignedIds.join(',');

    if (changed) {
      setDailyProgress(updated);
      saveDailyProgress(updated);
    }

    const visibleIds = updated.assignedIds.slice(0, settings.dailyTarget);
    if (visibleIds.length === 0) {
      setDailyEntries([]);
      setDailyEntriesReady(true);
      return;
    }

    let cancelled = false;
    void ensureEntriesLoaded(visibleIds).then(async (cache) => {
      if (cancelled) return;
      const visibleDaily = visibleIds
        .map((id) => cache[id])
        .filter((x): x is DictionaryEntry => Boolean(x));

      const famIds: number[] = [];
      for (const d of visibleDaily) {
        for (const fId of d.familyIds.slice(0, 6)) {
          if (!cache[fId]) famIds.push(fId);
        }
      }
      if (famIds.length > 0) {
        await ensureEntriesLoaded(famIds);
      }
      if (cancelled) return;

      setDailyEntries(visibleDaily);
      setDailyEntriesReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, [
    ready,
    gamePools,
    userDataLoaded,
    dateKey,
    settings.dailyTarget,
    settings.activeDecks,
    customCollections,
    knownSet,
    srsSet,
    dailyProgress?.dateKey,
    dailyProgress?.assignedIds.join(','),
    ensureEntriesLoaded,
  ]);

  // 2. Decoupled SRS metadata hydration: only fetches when new SRS card IDs are added
  useEffect(() => {
    if (!ready || !userDataLoaded || !srsCardIdsKey) return;
    const ids = srsCardIdsKey.split(',').map(Number);
    void ensureEntriesLoaded(ids);
  }, [ready, userDataLoaded, srsCardIdsKey, ensureEntriesLoaded]);

  const updateSettings = useCallback(async (next: UserSettings) => {
    setSettings(next);
    await saveSettings(next);
  }, []);

  const openInspectorById = useCallback(
    async (id: number, syncMode: 'push' | 'replace' | 'none' = 'push') => {
      activeWordIdRef.current = id;
      setDrawerOpen(true);
      setInspectorLoading(true);
      setInspectorTrail((prev) =>
        prev[prev.length - 1] === id ? prev : [...prev, id]
      );
      if (syncMode === 'push') pushUrl({ word: id });
      else if (syncMode === 'replace') replaceUrl({ word: id });

      const detail = await getEntryDetail(id);
      setInspectorDetail(detail);
      setInspectorLoading(false);
    },
    [getEntryDetail, pushUrl, replaceUrl]
  );

  const closeInspectorDrawer = useCallback(
    (syncMode: 'push' | 'none' = 'push') => {
      activeWordIdRef.current = null;
      setDrawerOpen(false);
      setInspectorTrail([]);
      if (syncMode === 'push') pushUrl({ word: null });
    },
    [pushUrl]
  );

  // Hydrate initial ?word=<id> deep-link once dictionary worker is ready
  useEffect(() => {
    if (!ready) return;
    const targetId = pendingDeepLinkWordRef.current;
    if (targetId === null) return;
    pendingDeepLinkWordRef.current = null;
    void openInspectorById(targetId, 'none');
  }, [ready, openInspectorById]);

  // Hydrate ?deck=<base64url> shared deck preview once dictionary worker is ready
  useEffect(() => {
    if (!ready || !sharedDeckPayload) return;
    let cancelled = false;
    setSharedDeckLoading(true);
    void getEntries(sharedDeckPayload.entryIds)
      .then((loaded) => {
        if (!cancelled) {
          setSharedDeckEntries(loaded);
          setSharedDeckLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSharedDeckEntries([]);
          setSharedDeckLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [ready, sharedDeckPayload, getEntries]);

  const handleCloseSharedDeckModal = useCallback(() => {
    setSharedDeckPayload(null);
    setSharedDeckEntries([]);
    replaceUrl({ deck: null });
  }, [replaceUrl]);

  // Browser Back / Forward (popstate) synchronization
  useEffect(() => {
    const onPopState = () => {
      const next = parseUrlState(window.location.search);
      setTab(next.tab);
      setGameTab(next.game);
      if (next.tab === 'dictionary') {
        setDictQuery(next.q);
        setDictMode(next.mode);
        setDictFilters((prev) => ({ ...prev, category: next.cat }));
      }
      if (next.deck) {
        const decoded = decodeSharedDeckParam(next.deck);
        setSharedDeckPayload(decoded);
      } else {
        setSharedDeckPayload(null);
        setSharedDeckEntries([]);
      }
      if (next.word !== null) {
        if (activeWordIdRef.current !== next.word || !drawerOpen) {
          void openInspectorById(next.word, 'none');
        }
      } else if (drawerOpen || activeWordIdRef.current !== null) {
        setShareEntry(null);
        closeInspectorDrawer('none');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [drawerOpen, openInspectorById, closeInspectorDrawer]);

  const inspectId = useCallback(
    (id: number) => {
      void openInspectorById(id, 'push');
    },
    [openInspectorById]
  );

  const inspectHeadword = useCallback(
    async (hw: string) => {
      setDrawerOpen(true);
      setInspectorLoading(true);
      const detail = await getByHeadword(hw);
      if (detail) {
        activeWordIdRef.current = detail.entry.id;
        setInspectorTrail((prev) =>
          prev[prev.length - 1] === detail.entry.id
            ? prev
            : [...prev, detail.entry.id]
        );
        setInspectorDetail(detail);
        pushUrl({ word: detail.entry.id });
      }
      setInspectorLoading(false);
    },
    [getByHeadword, pushUrl]
  );

  const handleSurpriseMe = useCallback(
    async (filters: SearchFilters) => {
      setLastRandomFilters(filters);
      setDrawerOpen(true);
      setInspectorLoading(true);
      const detail = await getRandomEntryDetail({
        filters,
        excludeIds: inspectorTrail,
        preferRich: true,
      });
      if (detail) {
        activeWordIdRef.current = detail.entry.id;
        setInspectorTrail((prev) =>
          prev[prev.length - 1] === detail.entry.id
            ? prev
            : [...prev, detail.entry.id]
        );
        setInspectorDetail(detail);
        pushUrl({ word: detail.entry.id });
      }
      setInspectorLoading(false);
    },
    [getRandomEntryDetail, inspectorTrail, pushUrl]
  );

  const handleNextRandomInDrawer = useCallback(async () => {
    setDrawerOpen(true);
    setInspectorLoading(true);
    const detail = await getRandomEntryDetail({
      filters: tab === 'dictionary' && lastRandomFilters ? lastRandomFilters : undefined,
      excludeIds: inspectorTrail,
      preferRich: true,
    });
    if (detail) {
      activeWordIdRef.current = detail.entry.id;
      setInspectorTrail((prev) =>
        prev[prev.length - 1] === detail.entry.id
          ? prev
          : [...prev, detail.entry.id]
      );
      setInspectorDetail(detail);
      replaceUrl({ word: detail.entry.id });
    }
    setInspectorLoading(false);
  }, [getRandomEntryDetail, tab, lastRandomFilters, inspectorTrail, replaceUrl]);

  const handleSelectCategoryJump = useCallback(
    (category: CategoryTag) => {
      activeWordIdRef.current = null;
      setDrawerOpen(false);
      setInspectorTrail([]);
      setDictFilters((prev) => ({ ...prev, category }));
      setDictMode('search');
      setTab('dictionary');
      pushUrl({ tab: 'dictionary', cat: category, word: null, mode: 'search' });
    },
    [pushUrl]
  );

  const jumpTrailIndex = useCallback(
    async (idx: number) => {
      if (idx < 0 || idx >= inspectorTrail.length) return;
      const targetId = inspectorTrail[idx];
      activeWordIdRef.current = targetId;
      setInspectorTrail((prev) => prev.slice(0, idx + 1));
      setInspectorLoading(true);
      replaceUrl({ word: targetId });
      const detail = await getEntryDetail(targetId);
      setInspectorDetail(detail);
      setInspectorLoading(false);
    },
    [inspectorTrail, getEntryDetail, replaceUrl]
  );

  const handleSwapKnown = async (entryId: number) => {
    if (!gamePools || !dailyProgress) return;
    await markWordKnown(entryId);
    const nextKnownIds = Array.from(new Set([...knownIds, entryId]));
    setKnownIds(nextKnownIds);
    setSrsCards((prev) => prev.filter((c) => c.entryId !== entryId));

    const pool = buildActiveCandidatePool(
      gamePools,
      settings.activeDecks,
      customCollections
    );
    const excluded = new Set<number>([
      ...nextKnownIds,
      ...dailyProgress.assignedIds,
      ...dailyProgress.swappedIds,
      entryId,
      ...srsCards.map((c) => c.entryId),
    ]);

    const replacement = pickReplacementWordId(
      pool,
      excluded,
      dateKey,
      dailyProgress.swappedIds.length + 50
    );

    const nextAssigned = dailyProgress.assignedIds.filter((id) => id !== entryId);
    if (replacement !== null) nextAssigned.push(replacement);

    const nextProgress: DailyProgressState = {
      ...dailyProgress,
      assignedIds: nextAssigned,
      swappedIds: [...dailyProgress.swappedIds, entryId],
    };
    setDailyProgress(nextProgress);
    await saveDailyProgress(nextProgress);
  };

  const handleCompleteDailyWord = async (entryId: number) => {
    if (!dailyProgress) return;
    if (!srsSet.has(entryId)) {
      const card = await createNewSrsCard(entryId, new Date());
      await putSrsCard(card);
      setSrsCards((prev) => [...prev, card]);
    }

    const completedIds = Array.from(new Set([...dailyProgress.completedIds, entryId]));
    const prevDay = getPreviousDateKey(dateKey);
    const shouldBumpStreak = dailyProgress.lastStreakDate !== dateKey;
    const nextStreak = shouldBumpStreak
      ? dailyProgress.lastStreakDate === prevDay
        ? dailyProgress.streakCount + 1
        : 1
      : dailyProgress.streakCount;

    const nextProgress: DailyProgressState = {
      ...dailyProgress,
      completedIds,
      streakCount: nextStreak,
      lastStreakDate: dateKey,
    };
    setDailyProgress(nextProgress);
    await saveDailyProgress(nextProgress);
    handleLogActivity(1);
  };

  const handleRefreshUncompleted = async () => {
    if (!gamePools || !dailyProgress) return;
    const completedSet = new Set(dailyProgress.completedIds);
    const kept = dailyProgress.assignedIds.filter((id) => completedSet.has(id));
    const skipped = dailyProgress.assignedIds.filter((id) => !completedSet.has(id));

    const pool = buildActiveCandidatePool(
      gamePools,
      settings.activeDecks,
      customCollections
    );
    const excluded = new Set<number>([
      ...knownIds,
      ...kept,
      ...skipped,
      ...dailyProgress.swappedIds,
      ...srsCards.map((c) => c.entryId),
    ]);

    const nextAssigned = [...kept];
    let salt = dailyProgress.swappedIds.length + skipped.length + (Date.now() % 10000);
    while (nextAssigned.length < settings.dailyTarget) {
      const pick = pickReplacementWordId(pool, excluded, dateKey, salt++);
      if (pick === null) break;
      excluded.add(pick);
      nextAssigned.push(pick);
    }

    const nextProgress: DailyProgressState = {
      ...dailyProgress,
      assignedIds: nextAssigned,
      swappedIds: [...dailyProgress.swappedIds, ...skipped],
    };
    setDailyProgress(nextProgress);
    await saveDailyProgress(nextProgress);
  };

  const handleAddToSrs = async (entryId: number) => {
    if (srsSet.has(entryId)) return;
    if (knownSet.has(entryId)) {
      await unmarkWordKnown(entryId);
      setKnownIds((prev) => prev.filter((id) => id !== entryId));
    }
    const card = await createNewSrsCard(entryId, new Date());
    await putSrsCard(card);
    setSrsCards((prev) => [...prev, card]);
  };

  const handleBatchAddToSrs = useCallback(
    async (entryIds: number[]) => {
      const existingSrs = new Set(srsCards.map((c) => c.entryId));
      const toAdd = Array.from(
        new Set(entryIds.filter((id) => !existingSrs.has(id)))
      );
      if (toAdd.length === 0) return;

      const now = new Date();
      const createdCards: StoredSrsCard[] = [];
      const unmarkedKnown = new Set<number>();

      for (const id of toAdd) {
        if (knownSet.has(id)) {
          await unmarkWordKnown(id);
          unmarkedKnown.add(id);
        }
        const card = await createNewSrsCard(id, now);
        await putSrsCard(card);
        createdCards.push(card);
      }

      if (unmarkedKnown.size > 0) {
        setKnownIds((prev) => prev.filter((id) => !unmarkedKnown.has(id)));
      }
      if (createdCards.length > 0) {
        setSrsCards((prev) => [...prev, ...createdCards]);
      }
    },
    [srsCards, knownSet]
  );

  const handleDeleteCollection = useCallback(
    (id: string) => {
      const deckKey = customToDeckKey(id);
      const nextCollections = deleteCollection(customCollections, id);
      persistCollections(nextCollections);
      if (settings.activeDecks.includes(deckKey)) {
        const filtered = settings.activeDecks.filter((d) => d !== deckKey);
        void updateSettings({
          ...settings,
          activeDecks: filtered.length > 0 ? filtered : ['curated'],
        });
      }
    },
    [customCollections, persistCollections, settings, updateSettings]
  );

  const handleUseCollectionInDailyWords = useCallback(
    (collectionId: string) => {
      const deckKey = customToDeckKey(collectionId);
      const alreadyActive = settings.activeDecks.includes(deckKey);
      const nextDecks = alreadyActive
        ? settings.activeDecks
        : toggleActiveDeckSmart(settings.activeDecks, deckKey);
      if (!alreadyActive) {
        void updateSettings({ ...settings, activeDecks: nextDecks });
      }
      setTab('daily');
      pushUrl({ tab: 'daily' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [settings, updateSettings, pushUrl]
  );

  const handleImportSharedDeck = useCallback(
    async (options: { name: string; entryIds: number[]; addToFsrs: boolean }) => {
      const { collections: next } = createCollection(
        customCollections,
        options.name,
        options.entryIds
      );
      persistCollections(next);
      if (options.addToFsrs && options.entryIds.length > 0) {
        await handleBatchAddToSrs(options.entryIds);
      }
      setSharedDeckPayload(null);
      setSharedDeckEntries([]);
      setTab('review');
      setFocusDecksTrigger((n) => n + 1);
      replaceUrl({ tab: 'review', deck: null });
    },
    [customCollections, persistCollections, handleBatchAddToSrs, replaceUrl]
  );

  const handleToggleKnownFromDrawer = async (entryId: number) => {
    if (knownSet.has(entryId)) {
      await unmarkWordKnown(entryId);
      setKnownIds((prev) => prev.filter((id) => id !== entryId));
    } else {
      await markWordKnown(entryId);
      setKnownIds((prev) => [...prev, entryId]);
      setSrsCards((prev) => prev.filter((c) => c.entryId !== entryId));
    }
  };

  const handleRateCard = async (entryId: number, grade: Grade) => {
    const existing = srsCards.find((c) => c.entryId === entryId);
    if (!existing) return;
    const updated = await applySrsRating(existing, grade, new Date());
    await putSrsCard(updated);
    setSrsCards((prev) => prev.map((c) => (c.entryId === entryId ? updated : c)));
    handleLogActivity(1);
  };

  const dueCount = useMemo(() => {
    return srsCards.filter((c) => new Date(c.dueAt).getTime() <= nowTick).length;
  }, [srsCards, nowTick]);

  const navItems: Array<{
    key: NavTab;
    dv: string;
    en: string;
    icon: typeof BookOpen;
    badge?: number;
  }> = [
    { key: 'daily', dv: 'ދުވަހުގެ ބަސް', en: 'Daily', icon: BookOpen },
    { key: 'dictionary', dv: 'ބަސްފޮތް', en: 'Dictionary', icon: Search },
    { key: 'games', dv: 'ކުޅިވަރު', en: 'Games', icon: Gamepad2 },
    { key: 'review', dv: 'މުރާޖަޢާ', en: 'Review', icon: Brain, badge: dueCount },
  ];

  const activeLangOption =
    UI_LANGUAGE_OPTIONS.find((opt) => opt.key === lang) ?? UI_LANGUAGE_OPTIONS[0];

  const textDir = getUiDirection(lang);

  return (
    <div
      className="min-h-screen bg-[#FAF7F2] text-[#142126] dark:bg-[#0B161A] dark:text-[#F1F5F9]"
      dir="ltr"
    >
      {/* Top Header */}
      <header className="safe-top sticky top-0 z-30 border-b border-[#E4DCCE] bg-[#FAF7F2]/90 backdrop-blur-md dark:border-[#213840] dark:bg-[#0B161A]/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6 sm:py-3">
          <button
            type="button"
            onClick={scrollToTopSmooth}
            aria-label={t('ކޮށާރު — މައްޗަށް ދޭ', 'Koshaaru — Scroll to top', lang)}
            className="flex min-w-0 cursor-pointer items-center gap-2.5 sm:gap-3 rounded-xl text-left transition hover:opacity-90"
          >
            <img src="/icon.svg" alt="" className="h-8 w-8 sm:h-9 sm:w-9 shrink-0 rounded-xl shadow-xs" />
            <div className="min-w-0 text-left">
              <div
                dir={textDir}
                className="font-display-thaana whitespace-nowrap py-0.5 text-left text-base sm:text-lg font-bold leading-[1.9] text-[#142126] dark:text-[#F1F5F9]"
              >
                {t('ކޮށާރު', 'Koshaaru', lang)}
              </div>
              <div
                dir={textDir}
                className="min-h-4 text-left text-[11px] leading-5 text-[#52636A] dark:text-[#9BB0B8]"
              >
                {report
                  ? lang === 'en'
                    ? `${report.canonicalEntryCount.toLocaleString()} Dhivehi words`
                    : `${report.canonicalEntryCount.toLocaleString()} ދިވެހި ލަފުޒު`
                  : t('ބަސްތައް ލޯޑުވަނީ...', 'Loading dictionary...', lang)}
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {/* 2-way Segmented Language Switcher (Desktop/Tablet) */}
            <div
              role="group"
              aria-label="UI Language"
              dir="ltr"
              className="hidden items-center rounded-xl border border-[#E4DCCE] bg-white p-0.5 dark:border-[#213840] dark:bg-[#132329] sm:inline-flex"
            >
              {UI_LANGUAGE_OPTIONS.map((opt) => {
                const active = lang === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      updateSettings({
                        ...settings,
                        uiLanguage: opt.key,
                      })
                    }
                    className={`min-w-[3.75rem] cursor-pointer rounded-[10px] px-2.5 py-1.5 text-center text-xs font-semibold leading-[1.7] transition ${
                      active
                        ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Compact Toggle Language Button (Mobile < sm) */}
            <button
              type="button"
              onClick={() =>
                updateSettings({
                  ...settings,
                  uiLanguage: nextUiLanguage(settings.uiLanguage),
                })
              }
              aria-label="Switch UI language"
              className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-xl border border-[#E4DCCE] bg-white px-2 py-1.5 text-xs font-semibold text-[#142126] transition hover:bg-[#F2ECE1] sm:hidden dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:bg-[#182C33]"
            >
              <Languages className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
              <span className="leading-[1.7]">{activeLangOption.shortLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void triggerHaptic('light');
                setProgressOpen(true);
              }}
              aria-label={t('ކުރިއެރުމާއި ތަފާސްހިސާބު', 'Mastery & Progress', lang)}
              title={t('ކުރިއެރުމާއި ތަފާސްހިސާބު', 'Mastery & Progress', lang)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-white p-1.5 sm:px-2.5 sm:py-2 text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E]/50 hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]"
            >
              <Trophy className="h-4 w-4 shrink-0 text-[#D95D39] dark:text-[#FB923C]" />
              <span dir={textDir} className="hidden lg:inline leading-none">
                {t('ކުރިއެރުން', 'Progress', lang)}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                updateSettings({
                  ...settings,
                  theme: settings.theme === 'light' ? 'dark' : 'light',
                })
              }
              aria-label="Toggle theme"
              className="cursor-pointer rounded-xl border border-[#E4DCCE] bg-white p-1.5 sm:p-2 text-[#142126] transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:bg-[#1E3640]"
            >
              {settings.theme === 'light' ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4 text-amber-400" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings and backup"
              className="cursor-pointer rounded-xl border border-[#E4DCCE] bg-white p-1.5 sm:p-2 text-[#142126] transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:hover:bg-[#1E3640]"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout (Desktop RTL Sidebar + Content) */}
      <div className="safe-bottom-content mx-auto flex max-w-6xl gap-6 px-4 pt-5 sm:px-6">
        <aside className="hidden w-56 shrink-0 md:block">
          <nav className="sticky top-22 space-y-1.5 rounded-3xl border border-[#E4DCCE] bg-white p-2.5 shadow-xs dark:border-[#213840] dark:bg-[#132329]">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSelectNavTab(item.key)}
                  className={`flex min-h-[42px] w-full cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2 text-sm font-semibold transition ${
                    active
                      ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                      : 'text-[#52636A] hover:bg-[#F2ECE1] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:bg-[#182C33] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span dir={textDir} className="truncate py-0.5 leading-[1.9]">
                      {t(item.dv, item.en, lang)}
                    </span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        active
                          ? 'bg-white/20 text-white dark:bg-[#0B161A]/20 dark:text-[#0B161A]'
                          : 'bg-[#D95D39] text-white dark:bg-[#FB923C] dark:text-[#0B161A]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main View Canvas */}
        <main className="min-w-0 flex-1">
          {pendingOtaUpdate && !otaBannerDismissed && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#0D6E6E]/35 bg-[#0D6E6E]/10 px-3.5 py-2.5 text-xs dark:border-[#2DD4BF]/35 dark:bg-[#2DD4BF]/12">
              <div
                dir={textDir}
                className="font-semibold text-[#0D6E6E] dark:text-[#2DD4BF]"
              >
                {t(
                  `އާ އަޕްޑޭޓެއް (v${pendingOtaUpdate.version}) ޑައުންލޯޑްވެއްޖެ. ރީސްޓާޓްކޮށްލުމުން އަޅާނެ.`,
                  `Update v${pendingOtaUpdate.version} is downloaded and ready to apply.`,
                  lang
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void applyDownloadedOtaBundle(pendingOtaUpdate.bundleId)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-[#0D6E6E] px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span dir={textDir}>
                    {t('މިހާރު އަޕްޑޭޓް އަޅާ', 'Restart & Apply', lang)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setOtaBannerDismissed(true)}
                  aria-label="Dismiss update banner"
                  className="cursor-pointer rounded-lg p-1 text-[#52636A] hover:bg-black/5 dark:text-[#9BB0B8] dark:hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
          {error ? (
            <div className="rounded-3xl border border-rose-300 bg-rose-50 p-6 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-200">
              {error}
            </div>
          ) : !ready ? (
            <div className="space-y-5" aria-busy="true" aria-label="Loading dictionary">
              {/* Structure-matched Hero Skeleton */}
              <div className="rounded-3xl border border-[#E4DCCE] bg-white p-5 sm:p-6 shadow-xs dark:border-[#213840] dark:bg-[#132329]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="h-6 w-36 animate-pulse rounded-full bg-[#0D6E6E]/12 dark:bg-[#2DD4BF]/15" />
                    <div className="h-8 w-56 animate-pulse rounded-xl bg-[#E4DCCE]/70 dark:bg-[#213840]" />
                    <div className="h-4 w-72 max-w-full animate-pulse rounded-lg bg-[#E4DCCE]/50 dark:bg-[#182C33]" />
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-14 w-28 animate-pulse rounded-2xl bg-[#F2ECE1] dark:bg-[#182C33]" />
                    <div className="h-11 w-28 animate-pulse rounded-2xl bg-[#F2ECE1] dark:bg-[#182C33]" />
                  </div>
                </div>
                <div className="mt-5 h-2.5 w-full animate-pulse rounded-full bg-[#F2ECE1] dark:bg-[#182C33]" />
                <div className="mt-4 flex flex-wrap gap-2 border-t border-[#E4DCCE]/60 pt-3.5 dark:border-[#213840]">
                  <div className="h-7 w-28 animate-pulse rounded-full bg-[#F2ECE1] dark:bg-[#182C33]" />
                  <div className="h-7 w-24 animate-pulse rounded-full bg-[#F2ECE1] dark:bg-[#182C33]" />
                  <div className="h-7 w-28 animate-pulse rounded-full bg-[#F2ECE1] dark:bg-[#182C33]" />
                </div>
              </div>
              {/* Structure-matched Word Card Skeletons */}
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="rounded-3xl border border-[#E4DCCE] bg-white p-5 sm:p-6 dark:border-[#213840] dark:bg-[#132329]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="h-9 w-36 animate-pulse rounded-xl bg-[#E4DCCE]/70 dark:bg-[#213840]" />
                    <div className="h-9 w-32 animate-pulse rounded-xl bg-[#F2ECE1] dark:bg-[#182C33]" />
                  </div>
                  <div className="mt-4 h-16 w-full animate-pulse rounded-2xl bg-[#FAF7F2] dark:bg-[#0F1E24]" />
                  <div className="mt-4 space-y-2">
                    <div className="h-4 w-5/6 animate-pulse rounded-lg bg-[#E4DCCE]/50 dark:bg-[#182C33]" />
                    <div className="h-4 w-2/3 animate-pulse rounded-lg bg-[#E4DCCE]/40 dark:bg-[#182C33]" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <>
              {tab === 'daily' && (
                <DailyWordsView
                  settings={settings}
                  progress={dailyProgress}
                  dailyEntries={dailyEntries}
                  familyLookup={entriesById}
                  headwordSet={headwordSet}
                  categoryPools={gamePools?.categoryPools}
                  customCollections={customCollections}
                  loading={!dailyEntriesReady}
                  onChangeTarget={(dailyTarget: DailyTarget) =>
                    updateSettings({ ...settings, dailyTarget })
                  }
                  onToggleDeck={(deck: DeckKey) => {
                    const next = toggleActiveDeckSmart(settings.activeDecks, deck);
                    updateSettings({ ...settings, activeDecks: next });
                  }}
                  onSwapKnown={handleSwapKnown}
                  onCompleteDailyWord={handleCompleteDailyWord}
                  onRefreshUncompleted={handleRefreshUncompleted}
                  onToggleEnglish={(enabled) =>
                    updateSettings({ ...settings, showEnglish: enabled })
                  }
                  onInspectId={inspectId}
                  onInspectHeadword={inspectHeadword}
                  onShareEntry={setShareEntry}
                  onSelectCategory={handleSelectCategoryJump}
                  bookmarkSet={bookmarkSet}
                  onToggleBookmark={handleToggleBookmark}
                />
              )}

              {tab === 'dictionary' && (
                <Suspense fallback={<ViewSuspenseFallback />}>
                  <DictionaryView
                    settings={settings}
                    headwordSet={headwordSet}
                    categoryCounts={report?.categoryCounts}
                    dictMode={dictMode}
                    onDictModeChange={handleDictModeChange}
                    focusSearchTrigger={focusSearchTrigger}
                    query={dictQuery}
                    onQueryChange={handleDictQueryChange}
                    filters={dictFilters}
                    onFiltersChange={handleDictFiltersChange}
                    searchFn={search}
                    analyzePassage={analyzePassage}
                    bookmarkIds={bookmarkIds}
                    bookmarkSet={bookmarkSet}
                    srsSet={srsSet}
                    onToggleBookmark={handleToggleBookmark}
                    onAddToSrs={handleAddToSrs}
                    recentSearches={recentSearches}
                    onRecordRecentSearch={handleRecordRecentSearch}
                    onRemoveRecentSearch={handleRemoveRecentSearch}
                    onClearRecentSearches={handleClearRecentSearches}
                    onToggleIme={(enabled) =>
                      updateSettings({ ...settings, phoneticImeEnabled: enabled })
                    }
                    onToggleEnglish={(enabled) =>
                      updateSettings({ ...settings, showEnglish: enabled })
                    }
                    onToggleTopicsExpanded={(expanded) =>
                      updateSettings({ ...settings, topicsExpanded: expanded })
                    }
                    onInspectId={inspectId}
                    onInspectHeadword={inspectHeadword}
                    onSurpriseMe={handleSurpriseMe}
                    onShareEntry={setShareEntry}
                  />
                </Suspense>
              )}

              {tab === 'games' && gamePools && (
                <Suspense fallback={<ViewSuspenseFallback />}>
                  <GamesView
                    settings={settings}
                    gamePools={gamePools}
                    gameTab={gameTab}
                    onGameTabChange={handleSelectGameTab}
                    getEntries={getEntries}
                    checkWordleGuess={checkWordleGuess}
                    autocomplete={autocomplete}
                    getPathfinderPuzzle={getPathfinderPuzzle}
                    getPathfinderStep={getPathfinderStep}
                    getSpellingBeeHive={getSpellingBeeHive}
                    onLogActivity={handleLogActivity}
                    bookmarkSet={bookmarkSet}
                    srsSet={srsSet}
                    onToggleBookmark={handleToggleBookmark}
                    onAddToSrs={handleAddToSrs}
                    onInspectId={inspectId}
                    isOverlayOpen={
                      drawerOpen ||
                      settingsOpen ||
                      progressOpen ||
                      Boolean(shareEntry) ||
                      Boolean(sharedDeckPayload)
                    }
                  />
                </Suspense>
              )}

              {tab === 'review' && (
                <Suspense fallback={<ViewSuspenseFallback />}>
                  <ReviewView
                    settings={settings}
                    srsCards={srsCards}
                    knownIds={knownIds}
                    bookmarkIds={bookmarkIds}
                    customCollections={customCollections}
                    activeDailyDecks={settings.activeDecks}
                    focusDecksTrigger={focusDecksTrigger}
                    entriesById={entriesById}
                    headwordSet={headwordSet}
                    onEnsureEntries={ensureEntriesForCollections}
                    onRateCard={handleRateCard}
                    onMarkKnown={async (id) => {
                      await markWordKnown(id);
                      setKnownIds((prev) => Array.from(new Set([...prev, id])));
                      setSrsCards((prev) => prev.filter((c) => c.entryId !== id));
                    }}
                    onUnmarkKnown={async (id) => {
                      await unmarkWordKnown(id);
                      setKnownIds((prev) => prev.filter((x) => x !== id));
                    }}
                    onRemoveSrsCard={async (id) => {
                      await deleteSrsCard(id);
                      setSrsCards((prev) => prev.filter((c) => c.entryId !== id));
                    }}
                    onToggleBookmark={handleToggleBookmark}
                    onAddToSrs={handleAddToSrs}
                    onCreateCollection={handleCreateCollection}
                    onRenameCollection={handleRenameCollection}
                    onDeleteCollection={handleDeleteCollection}
                    onRemoveWordFromCollection={handleRemoveWordFromCollection}
                    onStudyCollectionInFsrs={(ids) => void handleBatchAddToSrs(ids)}
                    onUseCollectionInDailyWords={handleUseCollectionInDailyWords}
                    onInspectId={inspectId}
                    onInspectHeadword={inspectHeadword}
                    onNavigateDaily={() => handleSelectNavTab('daily')}
                  />
                </Suspense>
              )}
            </>
          )}
        </main>
      </div>

      {/* Isolated Floating Back-to-Top Button (never re-renders App on scroll) */}
      <ScrollToTopButton
        hidden={
          tab === 'games' ||
          drawerOpen ||
          settingsOpen ||
          progressOpen ||
          Boolean(shareEntry) ||
          Boolean(sharedDeckPayload)
        }
        lang={lang}
      />

      {/* Mobile Bottom Navigation */}
      <nav className="safe-bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-[#E4DCCE] bg-white/95 px-2 pt-1.5 backdrop-blur-md md:hidden dark:border-[#213840] dark:bg-[#132329]/95">
        <div className="grid grid-cols-4 gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectNavTab(item.key)}
                className={`relative flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl py-2 text-[11px] font-semibold transition ${
                  active
                    ? 'bg-[#0D6E6E]/12 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                    : 'text-[#52636A] dark:text-[#9BB0B8]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span dir={textDir} className="leading-[1.75]">
                  {lang === 'dv' ? item.dv : item.en}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute top-1.5 right-3 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D95D39] px-1 text-[10px] font-bold text-white dark:bg-[#FB923C] dark:text-[#0B161A]">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Slide-Over Word Inspector Drawer (lazy-loaded on demand) */}
      {drawerOpen && (
        <Suspense fallback={null}>
          <WordInspectorDrawer
            open={drawerOpen}
            trail={inspectorTrail}
            loading={inspectorLoading}
            detail={inspectorDetail}
            headwordSet={headwordSet}
            lang={lang}
            theme={settings.theme}
            showRomanization={settings.showRomanization}
            showEnglish={settings.showEnglish}
            onToggleEnglish={(enabled) =>
              updateSettings({ ...settings, showEnglish: enabled })
            }
            knownIds={knownSet}
            srsIds={srsSet}
            bookmarkSet={bookmarkSet}
            customCollections={customCollections}
            getWordWebData={getWordWebData}
            onClose={() => closeInspectorDrawer('push')}
            onJumpToIndex={jumpTrailIndex}
            onInspectId={inspectId}
            onInspectHeadword={inspectHeadword}
            onAddToSrs={handleAddToSrs}
            onToggleKnown={handleToggleKnownFromDrawer}
            onToggleBookmark={handleToggleBookmark}
            onToggleWordInCollection={handleToggleWordInCollection}
            onCreateCollectionAndAdd={handleCreateCollectionAndAdd}
            onNextRandom={handleNextRandomInDrawer}
            onShareEntry={setShareEntry}
            onSelectCategory={handleSelectCategoryJump}
          />
        </Suspense>
      )}

      {/* Mastery & Progress Dashboard Modal (lazy-loaded on demand) */}
      {progressOpen && (
        <Suspense fallback={null}>
          <ProgressModal
            open={progressOpen}
            onClose={() => setProgressOpen(false)}
            theme={settings.theme}
            lang={lang}
            knownIds={knownIds}
            srsCards={srsCards}
            bookmarkCount={bookmarks.length}
            customDeckCount={customCollections.length}
            dailyProgress={dailyProgress}
            gamePools={gamePools}
            onSelectCategory={(cat) => {
              setProgressOpen(false);
              handleSelectCategoryJump(cat);
            }}
          />
        </Suspense>
      )}

      {/* Shared ?deck= Import Modal (lazy-loaded on demand) */}
      {sharedDeckPayload && (
        <Suspense fallback={null}>
          <SharedDeckImportModal
            open={Boolean(sharedDeckPayload)}
            payload={sharedDeckPayload}
            entries={sharedDeckEntries}
            loading={sharedDeckLoading || !ready}
            lang={lang}
            showRomanization={settings.showRomanization}
            showEnglish={settings.showEnglish}
            onClose={handleCloseSharedDeckModal}
            onImport={(opts) => void handleImportSharedDeck(opts)}
          />
        </Suspense>
      )}

      {/* Shareable Word Card PNG Modal (lazy-loaded on demand) */}
      {shareEntry && (
        <Suspense fallback={null}>
          <ShareWordCardModal
            entry={shareEntry}
            defaultTheme={settings.theme}
            lang={lang}
            onClose={() => setShareEntry(null)}
          />
        </Suspense>
      )}

      {/* Settings & Backup Modal (lazy-loaded on demand) */}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            settings={settings}
            report={report}
            categoryPools={gamePools?.categoryPools}
            pendingOtaUpdate={pendingOtaUpdate}
            onOtaUpdateDownloaded={(update) => {
              setPendingOtaUpdate(update);
              setOtaBannerDismissed(false);
            }}
            onClose={() => setSettingsOpen(false)}
            onUpdateSettings={updateSettings}
            onImported={loadUserPersistence}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
