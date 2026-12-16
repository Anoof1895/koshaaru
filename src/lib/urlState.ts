import type { CategoryTag } from '../types/dictionary.ts';
import { CATEGORY_KEYS } from './labels.ts';

export type NavTab = 'daily' | 'dictionary' | 'games' | 'review';
export type GameTab = 'wordle' | 'clue' | 'quiz' | 'pathfinder';
export type DictMode = 'search' | 'reader';

export interface AppUrlState {
  tab: NavTab;
  word: number | null;
  q: string;
  cat: CategoryTag | '';
  game: GameTab;
  mode: DictMode;
}

const VALID_TABS = new Set<NavTab>(['daily', 'dictionary', 'games', 'review']);
const VALID_GAMES = new Set<GameTab>(['wordle', 'clue', 'quiz', 'pathfinder']);
const VALID_DICT_MODES = new Set<DictMode>(['search', 'reader']);
const VALID_CATEGORIES = new Set<string>(CATEGORY_KEYS);

export function parseUrlState(search: string): AppUrlState {
  const params = new URLSearchParams(search);

  const rawWord = params.get('word');
  let word: number | null = null;
  if (rawWord !== null && /^\d+$/.test(rawWord.trim())) {
    const parsed = Number(rawWord.trim());
    if (Number.isSafeInteger(parsed) && parsed >= 0) {
      word = parsed;
    }
  }

  const q = params.get('q') ?? '';
  const rawCat = params.get('cat') ?? '';
  const cat: CategoryTag | '' = VALID_CATEGORIES.has(rawCat)
    ? (rawCat as CategoryTag)
    : '';

  const rawGame = params.get('game');
  const game: GameTab =
    rawGame && VALID_GAMES.has(rawGame as GameTab)
      ? (rawGame as GameTab)
      : 'wordle';

  const rawMode = params.get('mode');
  const mode: DictMode =
    rawMode && VALID_DICT_MODES.has(rawMode as DictMode)
      ? (rawMode as DictMode)
      : 'search';

  const rawTab = params.get('tab');
  let tab: NavTab = 'daily';
  if (rawTab && VALID_TABS.has(rawTab as NavTab)) {
    tab = rawTab as NavTab;
  } else if (q.trim() || cat || mode === 'reader') {
    tab = 'dictionary';
  } else if (rawGame && VALID_GAMES.has(rawGame as GameTab)) {
    tab = 'games';
  }

  return { tab, word, q, cat, game, mode };
}

export function buildUrlSearch(
  state: Omit<AppUrlState, 'mode'> & { mode?: DictMode }
): string {
  const params = new URLSearchParams();

  if (state.tab !== 'daily') {
    params.set('tab', state.tab);
  }
  if (state.word !== null && Number.isSafeInteger(state.word) && state.word >= 0) {
    params.set('word', String(state.word));
  }
  if (state.tab === 'dictionary') {
    const trimmedQ = state.q.trim();
    if (trimmedQ) params.set('q', state.q);
    if (state.cat) params.set('cat', state.cat);
    if (state.mode === 'reader') params.set('mode', 'reader');
  }
  if (state.tab === 'games' && state.game !== 'wordle') {
    params.set('game', state.game);
  }

  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

export function syncBrowserUrl(
  state: Omit<AppUrlState, 'mode'> & { mode?: DictMode },
  mode: 'push' | 'replace'
): void {
  if (typeof window === 'undefined' || !window.history) return;
  const nextSearch = buildUrlSearch(state);
  if (window.location.search === nextSearch) return;
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  if (mode === 'push') {
    window.history.pushState(null, '', nextUrl);
  } else {
    window.history.replaceState(null, '', nextUrl);
  }
}
