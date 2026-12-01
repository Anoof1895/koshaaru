export const CORPUS_CACHE_NAME = 'koshaaru-corpus-v1';

export const CORPUS_FILES = [
  'dictionary-core.json',
  'dictionary-links.json',
  'game-pools.json',
] as const;

export type CorpusFilename = (typeof CORPUS_FILES)[number];

export function buildCorpusCacheKey(
  filename: CorpusFilename,
  corpusKey: string
): string {
  return `/__koshaaru_corpus/${encodeURIComponent(corpusKey)}/${filename}`;
}

function hasCacheStorage(): boolean {
  return typeof caches !== 'undefined' && typeof caches.open === 'function';
}

/**
 * Fetches a corpus JSON asset with resilient local -> CacheStorage fallback:
 * 1. Local `/data/<filename>` (Workbox CacheStorage on Web PWA, Vite dev, or builtin APK assets)
 * 2. `koshaaru-corpus-v1` CacheStorage keyed by `corpusKey` (survives Capacitor code-only OTA switches)
 */
export async function fetchCorpusAssetJson<T>(
  filename: CorpusFilename,
  corpusKey: string
): Promise<T> {
  const localUrl = `/data/${filename}`;
  try {
    const res = await fetch(localUrl);
    if (res.ok) {
      return (await res.json()) as T;
    }
  } catch {
    // Fall through to CacheStorage fallback
  }

  if (hasCacheStorage()) {
    try {
      const cache = await caches.open(CORPUS_CACHE_NAME);
      const cached = await cache.match(buildCorpusCacheKey(filename, corpusKey));
      if (cached && cached.ok) {
        return (await cached.json()) as T;
      }
    } catch {
      // Ignore CacheStorage read errors
    }
  }

  throw new Error(`Failed to load corpus asset: ${filename}`);
}

/**
 * Verifies that all 3 corpus assets for `corpusKey` are stored in `koshaaru-corpus-v1`
 * CacheStorage (populating any missing files from local `/data/*` and pruning stale versions).
 * Used on Capacitor Android so code-only OTA bundles stay 100% offline-safe without
 * duplicating the corpus on Web PWA (where Workbox already manages precaching).
 */
export async function ensureCorpusCached(corpusKey: string): Promise<boolean> {
  if (!corpusKey || !hasCacheStorage()) return false;

  try {
    const cache = await caches.open(CORPUS_CACHE_NAME);

    for (const filename of CORPUS_FILES) {
      const key = buildCorpusCacheKey(filename, corpusKey);
      const existing = await cache.match(key);
      if (existing && existing.ok) continue;

      const res = await fetch(`/data/${filename}`);
      if (!res.ok) return false;
      await cache.put(key, res.clone());
    }

    // Prune older corpus versions from CacheStorage to keep disk footprint lean
    const prefix = `/__koshaaru_corpus/${encodeURIComponent(corpusKey)}/`;
    const allRequests = await cache.keys();
    await Promise.all(
      allRequests.map((req) => {
        const url = new URL(req.url);
        if (!url.pathname.startsWith(prefix)) {
          return cache.delete(req);
        }
        return Promise.resolve(false);
      })
    );

    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true if all 3 corpus assets for `corpusKey` are already cached in CacheStorage.
 */
export async function isCorpusCached(corpusKey: string): Promise<boolean> {
  if (!corpusKey || !hasCacheStorage()) return false;
  try {
    const cache = await caches.open(CORPUS_CACHE_NAME);
    for (const filename of CORPUS_FILES) {
      const hit = await cache.match(buildCorpusCacheKey(filename, corpusKey));
      if (!hit || !hit.ok) return false;
    }
    return true;
  } catch {
    return false;
  }
}
