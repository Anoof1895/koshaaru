// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildCorpusCacheKey,
  ensureCorpusCached,
  fetchCorpusAssetJson,
} from '../src/lib/corpusCache.ts';

function createFakeCacheStorage() {
  const store = new Map<string, Response>();
  const fakeCache = {
    async match(key: string | Request) {
      const k = typeof key === 'string' ? key : new URL(key.url).pathname;
      const hit = store.get(k);
      return hit ? hit.clone() : undefined;
    },
    async put(key: string | Request, res: Response) {
      const k = typeof key === 'string' ? key : new URL(key.url).pathname;
      store.set(k, res);
    },
    async keys() {
      return Array.from(store.keys()).map(
        (k) => new Request(`https://localhost${k}`)
      );
    },
    async delete(key: string | Request) {
      const k = typeof key === 'string' ? key : new URL(key.url).pathname;
      return store.delete(k);
    },
  };
  return {
    store,
    cachesMock: {
      open: vi.fn(async () => fakeCache),
    },
  };
}

describe('corpusCache resilient local -> CacheStorage fallback', () => {
  const originalFetch = globalThis.fetch;
  const originalCaches = (globalThis as { caches?: unknown }).caches;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) {
      delete (globalThis as { caches?: unknown }).caches;
    } else {
      (globalThis as { caches?: unknown }).caches = originalCaches;
    }
  });

  it('falls back to CacheStorage when local /data/* returns 404 (code-only OTA bundle)', async () => {
    const { store, cachesMock } = createFakeCacheStorage();
    (globalThis as { caches?: unknown }).caches = cachesMock;

    const hash = 'abc123def4560000';
    store.set(
      buildCorpusCacheKey('game-pools.json', hash),
      new Response(JSON.stringify({ dailyCuratedIds: [1, 2, 3] }), { status: 200 })
    );

    globalThis.fetch = vi.fn(async () => new Response('Not Found', { status: 404 }));

    const pools = await fetchCorpusAssetJson<{ dailyCuratedIds: number[] }>(
      'game-pools.json',
      hash
    );
    expect(pools.dailyCuratedIds).toEqual([1, 2, 3]);
  });

  it('populates missing corpus files and prunes older corpus versions in ensureCorpusCached', async () => {
    const { store, cachesMock } = createFakeCacheStorage();
    (globalThis as { caches?: unknown }).caches = cachesMock;

    // Seed a stale version entry
    store.set(
      buildCorpusCacheKey('dictionary-core.json', 'stale-hash'),
      new Response('[]', { status: 200 })
    );

    globalThis.fetch = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));

    const ok = await ensureCorpusCached('new-hash-12345678');
    expect(ok).toBe(true);
    expect(store.has(buildCorpusCacheKey('dictionary-core.json', 'stale-hash'))).toBe(false);
    expect(store.has(buildCorpusCacheKey('dictionary-core.json', 'new-hash-12345678'))).toBe(true);
    expect(store.has(buildCorpusCacheKey('dictionary-links.json', 'new-hash-12345678'))).toBe(true);
    expect(store.has(buildCorpusCacheKey('game-pools.json', 'new-hash-12345678'))).toBe(true);
  });
});
