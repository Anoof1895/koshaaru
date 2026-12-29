import { fetchCorpusAssetJson } from '../lib/corpusCache.ts';
import { analyzeDhivehiPassage } from '../lib/dhivehiMorph.ts';
import { hydrateEntry, type CompactEntry } from '../lib/hydrate.ts';
import {
  buildPathfinderGraph,
  generatePathfinderPuzzle,
  getPathfinderStepInfo,
  type PathfinderGraph,
} from '../lib/pathfinder.ts';
import { buildWordGraphFromCorpus } from '../lib/wordGraph.ts';
import { generateSpellingBeeHive } from '../lib/spellingBee.ts';
import {
  buildSearchIndex,
  executeSearch,
  pickRandomEntryId,
  type SearchIndex,
} from '../lib/search.ts';
import {
  hasThaana,
  latinToThaanaPhonetic,
  normalizeLatinQuery,
} from '../lib/thaana.ts';
import { clearLegacyDictCache } from '../storage/db.ts';
import type {
  DictionaryEntry,
  GamePools,
  PipelineReport,
  SearchFilters,
} from '../types/dictionary.ts';

let entries: DictionaryEntry[] = [];
let links: number[][] | null = null;
let linksPromise: Promise<number[][]> | null = null;
let gamePools: GamePools | null = null;
let report: PipelineReport | null = null;
let corpusKey = '';

const headwordToId = new Map<string, number>();
let searchIndex: SearchIndex | null = null;
let pathfinderGraph: PathfinderGraph | null = null;
let wordle4ValidSet = new Set<number>();
let initPromise: Promise<void> | null = null;
let initialized = false;

function getSearchIndex(): SearchIndex {
  if (!searchIndex) {
    searchIndex = buildSearchIndex(entries);
  }
  return searchIndex;
}

async function getPathfinderGraph(): Promise<PathfinderGraph> {
  if (!pathfinderGraph) {
    const loadedLinks = await ensureLinksLoaded();
    pathfinderGraph = buildPathfinderGraph(entries, loadedLinks);
  }
  return pathfinderGraph;
}

async function ensureLinksLoaded(): Promise<number[][]> {
  if (links) return links;
  if (!linksPromise) {
    linksPromise = fetchCorpusAssetJson<number[][]>(
      'dictionary-links.json',
      corpusKey
    )
      .then((loaded) => {
        links = loaded;
        return loaded;
      })
      .catch(() => {
        linksPromise = null;
        return [];
      });
  }
  return linksPromise;
}

async function runInitialize(): Promise<void> {
  const reportResp = await fetch('/data/pipeline-report.json');
  if (!reportResp.ok) throw new Error('Failed to load pipeline-report.json');
  report = (await reportResp.json()) as PipelineReport;
  corpusKey = report.corpusHash ?? report.generatedAt;

  // Load core + pools only during boot; dictionary-links.json (579 KB) loads lazily on drawer open
  const [rawCore, loadedPools] = await Promise.all([
    fetchCorpusAssetJson<CompactEntry[]>('dictionary-core.json', corpusKey),
    fetchCorpusAssetJson<GamePools>('game-pools.json', corpusKey),
  ]);

  // Hydrate immediately without retaining rawCore so V8 can GC the compact array right away
  entries = rawCore.map(hydrateEntry);
  gamePools = loadedPools;
  wordle4ValidSet = new Set(gamePools.wordle4ValidIds);

  headwordToId.clear();
  for (let i = 0; i < entries.length; i++) {
    headwordToId.set(entries[i].headword, entries[i].id);
  }

  initialized = true;

  // Warm up SearchIndex after initial paint so DailyWordsView is never blocked by indexing
  setTimeout(() => {
    if (initialized && !searchIndex) {
      getSearchIndex();
    }
  }, 1500);

  // Reclaim legacy IndexedDB dict_cache (~15-30 MB) in background
  void clearLegacyDictCache().catch(() => {});
}

async function ensureInitialized(): Promise<void> {
  if (initialized) return;
  if (!initPromise) {
    initPromise = runInitialize().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

function runSearch(filters: SearchFilters, offset: number, limit: number) {
  const idx = getSearchIndex();
  return executeSearch(idx, filters, offset, limit);
}

async function getEntryDetail(id: number) {
  const entry = entries[id];
  if (!entry) return null;
  const loadedLinks = await ensureLinksLoaded();
  const mapIds = (ids: number[]) =>
    ids.map((x) => entries[x]).filter((x): x is DictionaryEntry => Boolean(x));

  const backlinkIds = loadedLinks[id] ?? [];
  return {
    entry,
    familyEntries: mapIds(entry.familyIds),
    synonymEntries: mapIds(
      Array.from(new Set([...entry.synonymIds, ...entry.synonymOfIds])).slice(0, 16)
    ),
    explicitBaseEntries: mapIds(entry.explicitBaseIds),
    backlinkEntries: mapIds(backlinkIds.slice(0, 40)),
    totalBacklinks: entry.referencedInCount,
  };
}

async function getRandomEntryDetail(payload?: Record<string, unknown>) {
  const idx = getSearchIndex();
  const randomId = pickRandomEntryId(idx, {
    filters: payload?.filters as SearchFilters | undefined,
    excludeIds: (payload?.excludeIds as number[] | undefined) ?? [],
    preferRich: payload?.preferRich !== false,
    seed: typeof payload?.seed === 'number' ? payload.seed : undefined,
  });
  return randomId !== null ? getEntryDetail(randomId) : null;
}

function autocompleteHeadwords(query: string, limit: number = 10) {
  const q = query.trim();
  if (!q) return [];
  const idx = getSearchIndex();
  const isTh = hasThaana(q);
  const ph = isTh ? q : latinToThaanaPhonetic(q);
  const romQ = isTh ? '' : normalizeLatinQuery(q);
  const out: Array<{ id: number; headword: string; romanized: string; score: number }> = [];

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.headword.includes(' ') || e.graphemeCount < 2) continue;
    let score = 0;
    if (e.headword === q || e.headword === ph) score = 1000;
    else if (e.headword.startsWith(q) || (ph && e.headword.startsWith(ph)))
      score = 700 - e.headword.length;
    else if (romQ && idx.normalizedRomans[i].startsWith(romQ))
      score = 500 - idx.normalizedRomans[i].length;
    else if (e.headword.includes(q) || (ph && e.headword.includes(ph)))
      score = 300 - e.headword.length;
    if (score > 0) {
      out.push({ id: e.id, headword: e.headword, romanized: e.romanized, score });
    }
  }
  out.sort((a, b) => b.score - a.score || a.id - b.id);
  return out.slice(0, limit);
}

self.onmessage = async (ev: MessageEvent) => {
  const { reqId, action, payload } = ev.data as {
    reqId: number;
    action: string;
    payload?: Record<string, unknown>;
  };

  try {
    await ensureInitialized();

    let result: unknown;
    switch (action) {
      case 'init':
        result = {
          report,
          gamePools,
          headwords: entries.map((e) => e.headword),
        };
        break;
      case 'search':
        result = runSearch(
          payload?.filters as SearchFilters,
          Number(payload?.offset ?? 0),
          Number(payload?.limit ?? 40)
        );
        break;
      case 'getEntries': {
        const ids = (payload?.ids as number[]) ?? [];
        result = ids.map((id) => entries[id]).filter(Boolean);
        break;
      }
      case 'getEntryDetail':
        result = await getEntryDetail(Number(payload?.id));
        break;
      case 'getRandomEntryDetail':
        result = await getRandomEntryDetail(payload);
        break;
      case 'getByHeadword': {
        const hw = String(payload?.headword ?? '').trim();
        const id = headwordToId.get(hw);
        result = id !== undefined ? await getEntryDetail(id) : null;
        break;
      }
      case 'checkWordleGuess': {
        const word = String(payload?.word ?? '').trim();
        const id = headwordToId.get(word);
        const valid = id !== undefined && wordle4ValidSet.has(id);
        result = {
          valid,
          entry: id !== undefined ? entries[id] : null,
        };
        break;
      }
      case 'autocomplete':
        result = autocompleteHeadwords(
          String(payload?.query ?? ''),
          Number(payload?.limit ?? 8)
        );
        break;
      case 'analyzePassage':
        result = analyzeDhivehiPassage(
          String(payload?.text ?? ''),
          headwordToId,
          entries
        );
        break;
      case 'getPathfinderPuzzle': {
        const graph = await getPathfinderGraph();
        const dateKey = String(payload?.dateKey ?? '');
        const practice = Boolean(payload?.practice);
        const seed =
          typeof payload?.seed === 'number' ? payload.seed : undefined;
        const seedKey = practice
          ? `${dateKey}:practice:${seed ?? Date.now()}`
          : dateKey;
        result = generatePathfinderPuzzle(graph, entries, seedKey, practice);
        break;
      }
      case 'getPathfinderStep': {
        const graph = await getPathfinderGraph();
        result = getPathfinderStepInfo(
          graph,
          entries,
          Number(payload?.currentId),
          Number(payload?.targetId)
        );
        break;
      }
      case 'getWordWebData': {
        const loadedLinks = await ensureLinksLoaded();
        const id = Number(payload?.id);
        const maxNodes =
          typeof payload?.maxNodes === 'number' ? payload.maxNodes : undefined;
        result = buildWordGraphFromCorpus(id, entries, loadedLinks, maxNodes);
        break;
      }
      case 'getSpellingBeeHive': {
        const dateKey = String(payload?.dateKey ?? '');
        const practice = Boolean(payload?.practice);
        const seed =
          typeof payload?.seed === 'number' ? payload.seed : undefined;
        result = generateSpellingBeeHive(entries, dateKey, {
          practice,
          seed,
        });
        break;
      }
      default:
        throw new Error(`Unknown worker action: ${action}`);
    }

    self.postMessage({ reqId, ok: true, result });
  } catch (err) {
    self.postMessage({
      reqId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
