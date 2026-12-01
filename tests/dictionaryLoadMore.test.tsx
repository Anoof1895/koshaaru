// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DictionaryEntry, SearchFilters, UserSettings } from '../src/types/dictionary.ts';
import type { SearchResponse } from '../src/hooks/useDictionary.ts';
import { DictionaryView } from '../src/views/DictionaryView.tsx';

function makeEntry(id: number, headword: string, romanized: string): DictionaryEntry {
  return {
    id,
    sourceIds: [id],
    headword,
    romanized,
    graphemeCount: 2,
    wordclasses: ['ނ'],
    rawWordclasses: ['ނ'],
    inferredWordclass: null,
    senses: ['މާނަ'],
    dialects: [],
    registers: [],
    synonymIds: [],
    synonymOfIds: [],
    explicitBaseIds: [],
    familyIds: [],
    familyRoot: null,
    referencedInCount: 0,
    isCuratedDaily: true,
  };
}

const SETTINGS: UserSettings = {
  dailyTarget: 3,
  activeDecks: ['curated'],
  theme: 'light',
  uiLanguage: 'en',
  showRomanization: true,
  showEnglish: false,
  phoneticImeEnabled: false,
};

describe('DictionaryView stale handleLoadMore guard', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
  });

  it('discards an in-flight handleLoadMore response when the query changes mid-request', async () => {
    let resolveStaleLoadMore: ((res: SearchResponse) => void) | null = null;

    const searchFn = vi.fn(
      (filters: SearchFilters, offset = 0): Promise<SearchResponse> => {
        if (filters.query === '' && offset === 0) {
          return Promise.resolve({
            total: 2,
            items: [{ id: 1, score: 100, matchType: 'exact' }],
            entries: [makeEntry(1, 'ފުރަތަމަ', 'furathama')],
          });
        }
        if (filters.query === '' && offset > 0) {
          return new Promise<SearchResponse>((resolve) => {
            resolveStaleLoadMore = resolve;
          });
        }
        return Promise.resolve({
          total: 1,
          items: [{ id: 99, score: 100, matchType: 'exact' }],
          entries: [makeEntry(99, 'ލޯބި', 'loabi')],
        });
      }
    );

    const renderView = async (query: string) => {
      await act(async () => {
        root.render(
          <DictionaryView
            settings={SETTINGS}
            headwordSet={new Set()}
            query={query}
            onQueryChange={() => {}}
            searchFn={searchFn}
            onToggleIme={() => {}}
            onToggleEnglish={() => {}}
            onInspectId={() => {}}
            onInspectHeadword={() => {}}
            onSurpriseMe={() => {}}
            onShareEntry={() => {}}
          />
        );
      });
    };

    await renderView('');
    await act(async () => {
      vi.advanceTimersByTime(100);
      await Promise.resolve();
    });

    expect(container.textContent).toContain('ފުރަތަމަ');

    // Start Load More (stays pending)
    const loadMoreBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Load More')
    );
    expect(loadMoreBtn).toBeTruthy();

    await act(async () => {
      loadMoreBtn!.click();
    });
    expect(resolveStaleLoadMore).toBeTruthy();

    // Change query while Load More is still in flight
    await renderView('loabi');
    await act(async () => {
      vi.advanceTimersByTime(100);
      await Promise.resolve();
    });

    expect(container.textContent).toContain('ލޯބި');
    expect(container.textContent).not.toContain('ފުރަތަމަ');

    // Now resolve the stale Load More from the old query
    await act(async () => {
      resolveStaleLoadMore!({
        total: 2,
        items: [{ id: 2, score: 90, matchType: 'exact' }],
        entries: [makeEntry(2, 'ބާނަތީޖާ', 'stale-result')],
      });
      await Promise.resolve();
    });

    // Stale entry MUST NOT be appended to the new query's results
    expect(container.textContent).toContain('ލޯބި');
    expect(container.textContent).not.toContain('ބާނަތީޖާ');
  });
});
