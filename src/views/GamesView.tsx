import { useState } from 'react';
import { Gamepad2 } from 'lucide-react';
import type { DictionaryEntry, GamePools, UserSettings } from '../types/dictionary.ts';
import type { GameTab } from '../lib/urlState.ts';
import { getUiDirection, t } from '../lib/labels.ts';
import { WordleGame } from './WordleGame.tsx';
import { ClueGame } from './ClueGame.tsx';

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
  onInspectId: (id: number) => void;
  isOverlayOpen?: boolean;
}

export function GamesView({
  settings,
  gamePools,
  gameTab: controlledGameTab,
  onGameTabChange,
  getEntries,
  checkWordleGuess,
  autocomplete,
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

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Compact Header + Game Switcher */}
      <section
        dir={textDir}
        className="rounded-3xl border border-[#E4DCCE] bg-white px-4 py-3 sm:px-5 sm:py-3.5 shadow-xs dark:border-[#213840] dark:bg-[#132329]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#D95D39]/12 text-[#B84524] dark:bg-[#FB923C]/15 dark:text-[#FB923C]">
              <Gamepad2 className="h-4.5 w-4.5" />
            </span>
            <h1 className="font-display-thaana truncate text-lg sm:text-xl font-bold leading-[1.9] text-[#142126] dark:text-[#F1F5F9]">
              {gameTab === 'wordle'
                ? t('ބަސްލީ — 4 އަކުރުގެ ވާރޑްލް', 'Basle — 4-Syllable Wordle', lang)
                : t('މާނަ ކުޅި — ރަދީފު ޗެލެންޖު', 'Maana Kulhi — Clue Challenge', lang)}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5" dir="ltr">
            <button
              type="button"
              onClick={() => setGameTab('wordle')}
              className={`thaana-pill cursor-pointer rounded-xl px-3 sm:px-3.5 py-1.5 text-xs font-bold transition ${
                gameTab === 'wordle'
                  ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                  : 'border border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
              }`}
            >
              {t('ބަސްލީ (Wordle)', 'Basle Wordle', lang)}
            </button>
            <button
              type="button"
              onClick={() => setGameTab('clue')}
              className={`thaana-pill cursor-pointer rounded-xl px-3 sm:px-3.5 py-1.5 text-xs font-bold transition ${
                gameTab === 'clue'
                  ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                  : 'border border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
              }`}
            >
              {t('މާނަ ކުޅި (Clue)', 'Maana Clue', lang)}
            </button>
          </div>
        </div>
      </section>

      {gameTab === 'wordle' ? (
        <WordleGame
          settings={settings}
          gamePools={gamePools}
          getEntries={getEntries}
          checkWordleGuess={checkWordleGuess}
          onInspectId={onInspectId}
          isOverlayOpen={isOverlayOpen}
        />
      ) : (
        <ClueGame
          settings={settings}
          gamePools={gamePools}
          getEntries={getEntries}
          autocomplete={autocomplete}
          onInspectId={onInspectId}
          isOverlayOpen={isOverlayOpen}
        />
      )}
    </div>
  );
}
