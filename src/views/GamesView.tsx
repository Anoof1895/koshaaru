import { Suspense, lazy, useState } from 'react';
import { Gamepad2 } from 'lucide-react';
import type { DictionaryEntry, GamePools, UserSettings } from '../types/dictionary.ts';
import type { GameTab } from '../lib/urlState.ts';
import type { PathfinderPuzzle, PathfinderStepInfo } from '../lib/pathfinder.ts';
import type { SpellingBeeHive } from '../lib/spellingBee.ts';
import { getUiDirection, t } from '../lib/labels.ts';
import { WordleGame } from './WordleGame.tsx';
import { ClueGame } from './ClueGame.tsx';

const TopicQuizGame = lazy(() =>
  import('./TopicQuizGame.tsx').then((m) => ({ default: m.TopicQuizGame }))
);
const PathfinderGame = lazy(() =>
  import('./PathfinderGame.tsx').then((m) => ({ default: m.PathfinderGame }))
);
const SpellingBeeGame = lazy(() =>
  import('./SpellingBeeGame.tsx').then((m) => ({ default: m.SpellingBeeGame }))
);

const EMPTY_SET = new Set<number>();
const NOOP_ID = (_id: number) => {};
const FALLBACK_PUZZLE = async (): Promise<PathfinderPuzzle | null> => null;
const FALLBACK_STEP = async (): Promise<PathfinderStepInfo | null> => null;
const FALLBACK_BEE = async (): Promise<SpellingBeeHive | null> => null;

function GameLoadingFallback() {
  return (
    <div
      aria-busy="true"
      className="space-y-3 rounded-3xl border border-[#E4DCCE] bg-white p-5 dark:border-[#213840] dark:bg-[#132329]"
    >
      <div className="h-6 w-44 animate-pulse rounded-xl bg-[#E4DCCE]/70 dark:bg-[#213840]" />
      <div className="h-36 w-full animate-pulse rounded-2xl bg-[#FAF7F2] dark:bg-[#0F1E24]" />
      <div className="grid grid-cols-2 gap-2">
        <div className="h-14 animate-pulse rounded-2xl bg-[#F2ECE1] dark:bg-[#182C33]" />
        <div className="h-14 animate-pulse rounded-2xl bg-[#F2ECE1] dark:bg-[#182C33]" />
      </div>
    </div>
  );
}

interface Props {
  settings: UserSettings;
  gamePools: GamePools;
  gameTab?: GameTab;
  onGameTabChange?: (next: GameTab) => void;
  getEntries: (ids: number[]) => Promise<DictionaryEntry[]>;
  checkWordleGuess: (
    word: string
  ) => Promise<{ valid: boolean; entry: DictionaryEntry | null }>;
  autocomplete: (
    query: string,
    limit?: number
  ) => Promise<Array<{ id: number; headword: string; romanized: string }>>;
  getPathfinderPuzzle?: (options: {
    dateKey: string;
    practice: boolean;
    seed?: number;
  }) => Promise<PathfinderPuzzle | null>;
  getPathfinderStep?: (
    currentId: number,
    targetId: number
  ) => Promise<PathfinderStepInfo | null>;
  getSpellingBeeHive?: (options: {
    dateKey: string;
    practice: boolean;
    seed?: number;
  }) => Promise<SpellingBeeHive | null>;
  onLogActivity?: (delta?: number) => void;
  bookmarkSet?: Set<number>;
  srsSet?: Set<number>;
  onToggleBookmark?: (entryId: number) => void;
  onAddToSrs?: (entryId: number) => void;
  onInspectId: (id: number) => void;
  isOverlayOpen?: boolean;
}

const GAME_TABS: Array<{
  key: GameTab;
  shortEn: string;
  fullEn: string;
  shortDv: string;
  fullDv: string;
}> = [
  {
    key: 'wordle',
    shortEn: 'Basle',
    fullEn: 'Basle Wordle',
    shortDv: 'ބަސްލީ',
    fullDv: 'ބަސްލީ (Wordle)',
  },
  {
    key: 'clue',
    shortEn: 'Maana',
    fullEn: 'Maana Clue',
    shortDv: 'މާނަ',
    fullDv: 'މާނަ ކުޅި',
  },
  {
    key: 'quiz',
    shortEn: 'Quiz',
    fullEn: 'Speed Quiz',
    shortDv: 'ކުއިޒް',
    fullDv: 'ޓޮޕިކް ކުއިޒް',
  },
  {
    key: 'pathfinder',
    shortEn: 'Pathfinder',
    fullEn: 'Pathfinder',
    shortDv: 'މަގު',
    fullDv: 'ރަދީފު މަގު',
  },
  {
    key: 'bee',
    shortEn: 'Hive',
    fullEn: 'Bas-Koshaaru',
    shortDv: 'ކޮށާރު',
    fullDv: 'ބަސް-ކޮށާރު',
  },
];

export function GamesView({
  settings,
  gamePools,
  gameTab: controlledGameTab,
  onGameTabChange,
  getEntries,
  checkWordleGuess,
  autocomplete,
  getPathfinderPuzzle,
  getPathfinderStep,
  getSpellingBeeHive,
  onLogActivity,
  bookmarkSet,
  srsSet,
  onToggleBookmark,
  onAddToSrs,
  onInspectId,
  isOverlayOpen = false,
}: Props) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);
  const [internalGameTab, setInternalGameTab] = useState<GameTab>('wordle');

  const gameTab = controlledGameTab ?? internalGameTab;
  const setGameTab = (next: GameTab) => {
    if (onGameTabChange) onGameTabChange(next);
    else setInternalGameTab(next);
  };

  const activeTitle =
    gameTab === 'wordle'
      ? t('ބަސްލީ — 4 އަކުރުގެ ވާރޑްލް', 'Basle — 4-Syllable Wordle', lang)
      : gameTab === 'clue'
      ? t('މާނަ ކުޅި — ރަދީފު ޗެލެންޖު', 'Maana Kulhi — Clue Challenge', lang)
      : gameTab === 'quiz'
      ? t('ޓޮޕިކް ސްޕީޑް ކުއިޒް', 'Topic Speed Quiz', lang)
      : gameTab === 'pathfinder'
      ? t('ރަދީފު މަގު — ޕާތުފައިންޑަރ', 'Radheef Pathfinder', lang)
      : t('ބަސް-ކޮށާރު — އަކުރު ހަތާ', 'Bas-Koshaaru — Spelling Bee', lang);

  return (
    <div className="space-y-2 sm:space-y-4">
      {/* Compact Header + 5-Game Switcher */}
      <section
        dir={textDir}
        className="rounded-2xl sm:rounded-3xl border border-[#E4DCCE] bg-white px-3 py-2 sm:px-5 sm:py-3.5 shadow-xs dark:border-[#213840] dark:bg-[#132329]"
      >
        <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <span className="flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-[#D95D39]/12 text-[#B84524] dark:bg-[#FB923C]/15 dark:text-[#FB923C]">
              <Gamepad2 className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
            </span>
            <h1 className="font-display-thaana truncate text-sm sm:text-xl font-bold leading-snug sm:leading-[1.9] text-[#142126] dark:text-[#F1F5F9]">
              {activeTitle}
            </h1>
          </div>

          <div
            className="koshaaru-strip-scroll flex w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:w-auto sm:shrink-0 sm:overflow-visible sm:pb-0"
            dir="ltr"
          >
            {GAME_TABS.map((item) => {
              const active = gameTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setGameTab(item.key)}
                  className={`thaana-pill shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-2.5 sm:px-3 py-1 sm:py-1.5 text-center text-[11px] sm:text-xs font-bold transition ${
                    active
                      ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                      : 'border border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:border-[#0D6E6E]/45 hover:bg-[#F2ECE1] hover:text-[#142126] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  <span className="sm:hidden">
                    {lang === 'en' ? item.shortEn : item.shortDv}
                  </span>
                  <span className="hidden sm:inline">
                    {lang === 'en' ? item.fullEn : item.fullDv}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {gameTab === 'wordle' && (
        <WordleGame
          settings={settings}
          gamePools={gamePools}
          getEntries={getEntries}
          checkWordleGuess={checkWordleGuess}
          onInspectId={onInspectId}
          isOverlayOpen={isOverlayOpen}
        />
      )}

      {gameTab === 'clue' && (
        <ClueGame
          settings={settings}
          gamePools={gamePools}
          getEntries={getEntries}
          autocomplete={autocomplete}
          onInspectId={onInspectId}
          isOverlayOpen={isOverlayOpen}
        />
      )}

      {gameTab === 'quiz' && (
        <Suspense fallback={<GameLoadingFallback />}>
          <TopicQuizGame
            settings={settings}
            gamePools={gamePools}
            getEntries={getEntries}
            bookmarkSet={bookmarkSet ?? EMPTY_SET}
            srsSet={srsSet ?? EMPTY_SET}
            onToggleBookmark={onToggleBookmark ?? NOOP_ID}
            onAddToSrs={onAddToSrs ?? NOOP_ID}
            onInspectId={onInspectId}
            isOverlayOpen={isOverlayOpen}
          />
        </Suspense>
      )}

      {gameTab === 'pathfinder' && (
        <Suspense fallback={<GameLoadingFallback />}>
          <PathfinderGame
            settings={settings}
            getPathfinderPuzzle={getPathfinderPuzzle ?? FALLBACK_PUZZLE}
            getPathfinderStep={getPathfinderStep ?? FALLBACK_STEP}
            getEntries={getEntries}
            onInspectId={onInspectId}
          />
        </Suspense>
      )}

      {gameTab === 'bee' && (
        <Suspense fallback={<GameLoadingFallback />}>
          <SpellingBeeGame
            settings={settings}
            getSpellingBeeHive={getSpellingBeeHive ?? FALLBACK_BEE}
            onInspectId={onInspectId}
            onLogActivity={onLogActivity}
            isOverlayOpen={isOverlayOpen}
          />
        </Suspense>
      )}
    </div>
  );
}
