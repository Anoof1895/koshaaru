// @vitest-environment jsdom
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DictionaryView } from '../src/views/DictionaryView.tsx';
import type { UserSettings } from '../src/types/dictionary.ts';

const SETTINGS: UserSettings = {
  dailyTarget: 3,
  activeDecks: ['curated'],
  theme: 'light',
  uiLanguage: 'en',
  showRomanization: true,
  showEnglish: true,
  phoneticImeEnabled: false,
  topicsExpanded: false,
};

function dispatchKey(key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  window.dispatchEvent(event);
  return event;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function ShortcutHarness({
  initialTab = 'dictionary',
  initialMode = 'search',
}: {
  initialTab?: 'daily' | 'dictionary' | 'games';
  initialMode?: 'search' | 'reader';
}) {
  const [tab, setTab] = useState<'daily' | 'dictionary' | 'games'>(initialTab);
  const [dictMode, setDictMode] = useState<'search' | 'reader'>(initialMode);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [query, setQuery] = useState('');

  // Mirrors App.tsx global `/` shortcut logic
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (tab === 'games') return;
      const isEditable = (el: EventTarget | Element | null): boolean => {
        if (!(el instanceof Element)) return false;
        if (el instanceof HTMLElement && el.isContentEditable) return true;
        return ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
      };
      if (isEditable(e.target) || isEditable(document.activeElement)) return;
      e.preventDefault();
      if (tab !== 'dictionary' || dictMode !== 'search') {
        setTab('dictionary');
        setDictMode('search');
      }
      setFocusTrigger((n) => n + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, dictMode]);

  return (
    <div data-active-tab={tab} data-dict-mode={dictMode}>
      {tab === 'dictionary' && (
        <DictionaryView
          settings={SETTINGS}
          headwordSet={new Set()}
          dictMode={dictMode}
          onDictModeChange={setDictMode}
          focusSearchTrigger={focusTrigger}
          query={query}
          onQueryChange={setQuery}
          searchFn={async () => ({ total: 0, items: [], entries: [] })}
          analyzePassage={async () => ({
            tokens: [],
            entriesById: {},
            totalThaanaWords: 0,
            matchedWordCount: 0,
            uniqueEntryIds: [],
          })}
          recentSearches={['loabi', 'dhivehi']}
          onToggleBookmark={vi.fn()}
          onToggleIme={vi.fn()}
          onToggleEnglish={vi.fn()}
          onInspectId={vi.fn()}
          onInspectHeadword={vi.fn()}
          onSurpriseMe={vi.fn()}
          onShareEntry={vi.fn()}
        />
      )}
    </div>
  );
}

describe('Dictionary keyboard shortcuts (/ and progressive Escape)', () => {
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

  it('switches to dictionary search and focuses input on global `/`, ignoring modals, editable elements, and games tab', async () => {
    await act(async () => {
      root.render(<ShortcutHarness initialTab="daily" />);
    });
    await flush();

    // Press `/` on Daily tab -> switches to Dictionary Search & focuses input
    await act(async () => {
      dispatchKey('/');
    });
    await flush();

    const wrapper = container.querySelector('[data-active-tab]');
    expect(wrapper?.getAttribute('data-active-tab')).toBe('dictionary');
    expect(wrapper?.getAttribute('data-dict-mode')).toBe('search');

    const input = container.querySelector('input[type="text"]') as HTMLInputElement | null;
    expect(input).toBeTruthy();
    expect(document.activeElement).toBe(input);

    // `/` kbd badge visible when empty
    const kbd = container.querySelector('kbd');
    expect(kbd?.textContent?.trim()).toBe('/');
    expect(kbd?.className).toContain('hidden');
    expect(kbd?.className).toContain('sm:inline-flex');

    // When a modal ([aria-modal="true"]) is open on Daily tab, `/` is ignored
    await act(async () => {
      root.render(<ShortcutHarness key="modal-check" initialTab="daily" />);
    });
    await flush();
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    await act(async () => {
      dispatchKey('/');
    });
    await flush();
    expect(
      container.querySelector('[data-active-tab]')?.getAttribute('data-active-tab')
    ).toBe('daily');
    modal.remove();

    // When an editable input is focused on Daily tab, `/` is ignored
    const outsideInput = document.createElement('input');
    document.body.appendChild(outsideInput);
    outsideInput.focus();
    await act(async () => {
      dispatchKey('/');
    });
    await flush();
    expect(
      container.querySelector('[data-active-tab]')?.getAttribute('data-active-tab')
    ).toBe('daily');
    outsideInput.remove();

    // On games tab, `/` must NOT steal focus or switch tabs
    await act(async () => {
      root.render(<ShortcutHarness key="games-check" initialTab="games" />);
    });
    await flush();
    await act(async () => {
      dispatchKey('/');
    });
    await flush();
    expect(
      container.querySelector('[data-active-tab]')?.getAttribute('data-active-tab')
    ).toBe('games');
  });

  it('handles progressive Escape: clear non-empty focused input -> blur empty input -> close keyboard/filters, and respects modals', async () => {
    await act(async () => {
      root.render(<ShortcutHarness initialTab="dictionary" />);
    });
    await flush();

    const input = container.querySelector('input[type="text"]') as HTMLInputElement;
    expect(input).toBeTruthy();

    // Open virtual keyboard and filters
    const kbBtn = container.querySelector(
      'button[aria-label="Toggle Thaana keyboard"]'
    ) as HTMLButtonElement;
    const filtersBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Filters')
    ) as HTMLButtonElement;

    await act(async () => {
      kbBtn.click();
      filtersBtn.click();
    });
    await flush();
    expect(kbBtn.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Wordclass');

    // Focus input and type a query
    await act(async () => {
      input.focus();
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      nativeSetter?.call(input, 'loabi');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    expect(input.value).toBe('loabi');

    // When a modal ([aria-modal="true"]) is open, Escape must NOT clear the input
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    await act(async () => {
      dispatchKey('Escape');
    });
    await flush();
    expect(input.value).toBe('loabi');
    modal.remove();

    // Step 1: Escape clears focused non-empty input and keeps focus
    await act(async () => {
      dispatchKey('Escape');
    });
    await flush();
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);

    // Step 2: Escape blurs focused empty input
    await act(async () => {
      dispatchKey('Escape');
    });
    await flush();
    expect(document.activeElement).not.toBe(input);
    // Keyboard & filters are still open until step 3
    expect(kbBtn.getAttribute('aria-pressed')).toBe('true');

    // Step 3: Escape while unfocused closes virtual keyboard & filters panel
    await act(async () => {
      dispatchKey('Escape');
    });
    await flush();
    expect(kbBtn.getAttribute('aria-pressed')).toBe('false');
    expect(container.textContent).not.toContain('Wordclass');
  });
});
