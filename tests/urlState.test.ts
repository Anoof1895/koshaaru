// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildUrlSearch,
  parseUrlState,
  syncBrowserUrl,
} from '../src/lib/urlState.ts';

describe('URL query-param state sync (urlState)', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/app/index.html');
  });

  it('parses tab, word, q, cat, and game params with smart defaults and validation', () => {
    expect(parseUrlState('')).toEqual({
      tab: 'daily',
      word: null,
      q: '',
      cat: '',
      game: 'wordle',
    });

    expect(parseUrlState('?word=42')).toEqual({
      tab: 'daily',
      word: 42,
      q: '',
      cat: '',
      game: 'wordle',
    });

    // Infers dictionary tab when q or cat is provided without tab
    expect(parseUrlState('?q=loabi&cat=people_emotions')).toEqual({
      tab: 'dictionary',
      word: null,
      q: 'loabi',
      cat: 'people_emotions',
      game: 'wordle',
    });

    // Infers games tab when game=clue is provided
    expect(parseUrlState('?game=clue')).toEqual({
      tab: 'games',
      word: null,
      q: '',
      cat: '',
      game: 'clue',
    });

    // Rejects invalid category, tab, and non-numeric word
    expect(parseUrlState('?tab=bogus&word=abc&cat=invalid')).toEqual({
      tab: 'daily',
      word: null,
      q: '',
      cat: '',
      game: 'wordle',
    });
  });

  it('builds minimal query strings preserving pathname and omitting defaults', () => {
    expect(
      buildUrlSearch({
        tab: 'daily',
        word: null,
        q: '',
        cat: '',
        game: 'wordle',
      })
    ).toBe('');

    expect(
      buildUrlSearch({
        tab: 'dictionary',
        word: 123,
        q: 'loabi',
        cat: 'maritime',
        game: 'wordle',
      })
    ).toBe('?tab=dictionary&word=123&q=loabi&cat=maritime');

    expect(
      buildUrlSearch({
        tab: 'games',
        word: null,
        q: 'ignored-on-games',
        cat: 'maritime',
        game: 'clue',
      })
    ).toBe('?tab=games&game=clue');
  });

  it('uses pushState vs replaceState while keeping pathname unchanged and skipping no-ops', () => {
    const pushSpy = vi.spyOn(window.history, 'pushState');
    const replaceSpy = vi.spyOn(window.history, 'replaceState');

    syncBrowserUrl(
      { tab: 'dictionary', word: 99, q: 'mas', cat: 'marine', game: 'wordle' },
      'push'
    );
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/app/index.html');
    expect(window.location.search).toBe('?tab=dictionary&word=99&q=mas&cat=marine');

    // No-op when search is identical
    syncBrowserUrl(
      { tab: 'dictionary', word: 99, q: 'mas', cat: 'marine', game: 'wordle' },
      'push'
    );
    expect(pushSpy).toHaveBeenCalledTimes(1);

    // Filter edit uses replaceState
    syncBrowserUrl(
      { tab: 'dictionary', word: 99, q: 'mas', cat: '', game: 'wordle' },
      'replace'
    );
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/app/index.html');
    expect(window.location.search).toBe('?tab=dictionary&word=99&q=mas');

    pushSpy.mockRestore();
    replaceSpy.mockRestore();
  });
});
