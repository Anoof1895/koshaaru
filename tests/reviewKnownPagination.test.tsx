// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DictionaryEntry, UserSettings } from '../src/types/dictionary.ts';
import { ReviewView } from '../src/views/ReviewView.tsx';

function makeEntry(id: number): DictionaryEntry {
  return {
    id,
    sourceIds: [id],
    headword: `ބަސް-${id}`,
    romanized: `bas-${id}`,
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

describe('ReviewView >120 known words lazy resolution', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('paginates and lazily loads known words past index 120 without leaking raw #id strings', async () => {
    const knownIds = Array.from({ length: 145 }, (_, i) => i + 1);
    const ensureSpy = vi.fn();

    function Harness() {
      const [entriesById, setEntriesById] = useState<Record<number, DictionaryEntry>>({});
      const handleEnsure = async (ids: number[]) => {
        ensureSpy(ids);
        const patch: Record<number, DictionaryEntry> = {};
        for (const id of ids) patch[id] = makeEntry(id);
        setEntriesById((prev) => ({ ...prev, ...patch }));
      };
      return (
        <ReviewView
          settings={SETTINGS}
          srsCards={[]}
          knownIds={knownIds}
          entriesById={entriesById}
          headwordSet={new Set()}
          onEnsureEntries={handleEnsure}
          onRateCard={async () => {}}
          onMarkKnown={() => {}}
          onUnmarkKnown={() => {}}
          onRemoveSrsCard={() => {}}
          onInspectId={() => {}}
          onInspectHeadword={() => {}}
          onNavigateDaily={() => {}}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    // Switch to Known tab
    const knownTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Known (145)')
    );
    expect(knownTabBtn).toBeTruthy();

    await act(async () => {
      knownTabBtn!.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(ensureSpy).toHaveBeenCalledTimes(1);
    expect(ensureSpy.mock.calls[0][0]).toHaveLength(60);
    expect(container.textContent).toContain('ބަސް-1');
    expect(container.textContent).toContain('ބަސް-60');
    expect(container.textContent).not.toContain('#1');

    // Load page 2 (61..120)
    const loadMore1 = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Load More')
    );
    expect(loadMore1).toBeTruthy();
    await act(async () => {
      loadMore1!.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain('ބަސް-120');

    // Load page 3 (121..145) — past the old 120 cap!
    const loadMore2 = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Load More')
    );
    expect(loadMore2).toBeTruthy();
    await act(async () => {
      loadMore2!.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('ބަސް-121');
    expect(container.textContent).toContain('ބަސް-145');
    expect(container.textContent).not.toContain('#145');
  });
});
