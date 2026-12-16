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

  it('parses tab, word, q, cat, game, and mode params with smart defaults and validation', () => {
    expect(parseUrlState('')).toEqual({
      tab: 'daily',
      word: null,
      q: '',
      cat: '',
      game: 'wordle',
      mode: 'search',
    });

    expect(parseUrlState('?word=42')).toEqual({
      tab: 'daily',
      word: 42,
      q: '',
      cat: '',
      game: 'wordle',
      mode: 'search',
    });

    // Infers dictionary tab when q or cat is provided without tab
    expect(parseUrlState('?q=loabi&cat=people_emotions')).toEqual({
      tab: 'dictionary',
      word: null,
      q: 'loabi',
      cat: 'people_emotions',
      game: 'wordle',
      mode: 'search',
    });

    // Infers dictionary tab when mode=reader is provided without tab
    expect(parseUrlState('?mode=reader')).toEqual({
      tab: 'dictionary',
      word: null,
      q: '',
      cat: '',
      game: 'wordle',
      mode: 'reader',
    });

    // Infers games tab when game=clue, quiz, or pathfinder is provided
    expect(parseUrlState('?game=clue')).toEqual({
      tab: 'games',
      word: null,
      q: '',
      cat: '',
      game: 'clue',
      mode: 'search',
    });

    expect(parseUrlState('?game=quiz')).toEqual({
      tab: 'games',
      word: null,
      q: '',
      cat: '',
      game: 'quiz',
      mode: 'search',
    });

    expect(parseUrlState('?game=pathfinder')).toEqual({
      tab: 'games',
      word: null,
      q: '',
      cat: '',
      game: 'pathfinder',
      mode: 'search',
    });

    // Rejects invalid category, tab, mode, and non-numeric word
    expect(parseUrlState('?tab=bogus&word=abc&cat=invalid&mode=bogus')).toEqual({
      tab: 'daily',
      word: null,
      q: '',
      cat: '',
      game: 'wordle',
      mode: 'search',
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
        mode: 'search',
      })
    ).toBe('');

    expect(
      buildUrlSearch({
        tab: 'dictionary',
        word: 123,
        q: 'loabi',
        cat: 'maritime',
        game: 'wordle',
        mode: 'search',
      })
    ).toBe('?tab=dictionary&word=123&q=loabi&cat=maritime');

    expect(
      buildUrlSearch({
        tab: 'dictionary',
        word: null,
        q: '',
        cat: '',
        game: 'wordle',
        mode: 'reader',
      })
    ).toBe('?tab=dictionary&mode=reader');

    expect(
      buildUrlSearch({
        tab: 'games',
        word: null,
        q: 'ignored-on-games',
        cat: 'maritime',
        game: 'clue',
        mode: 'reader',
      })
    ).toBe('?tab=games&game=clue');

    expect(
      buildUrlSearch({
        tab: 'games',
        word: null,
        q: '',
        cat: '',
        game: 'pathfinder',
        mode: 'search',
      })
    ).toBe('?tab=games&game=pathfinder');
  });

  it('uses pushState vs replaceState while keeping pathname unchanged and skipping no-ops', () => {
    const pushSpy = vi.spyOn(window.history, 'pushState');
    const replaceSpy = vi.spyOn(window.history, 'replaceState');

    syncBrowserUrl(
      { tab: 'dictionary', word: 99, q: 'mas', cat: 'marine', game: 'wordle', mode: 'search' },
      'push'
    );
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/app/index.html');
    expect(window.location.search).toBe('?tab=dictionary&word=99&q=mas&cat=marine');

    // No-op when search is identical
    syncBrowserUrl(
      { tab: 'dictionary', word: 99, q: 'mas', cat: 'marine', game: 'wordle', mode: 'search' },
      'push'
    );
    expect(pushSpy).toHaveBeenCalledTimes(1);

    // Filter edit uses replaceState
    syncBrowserUrl(
      { tab: 'dictionary', word: 99, q: 'mas', cat: '', game: 'wordle', mode: 'search' },
      'replace'
    );
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/app/index.html');
    expect(window.location.search).toBe('?tab=dictionary&word=99&q=mas');

    pushSpy.mockRestore();
    replaceSpy.mockRestore();
  });
});
