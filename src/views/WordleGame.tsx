import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Info, RotateCcw, Share2, Trophy } from 'lucide-react';
import type { DictionaryEntry, GamePools, UserSettings } from '../types/dictionary.ts';
import type { GameStats, WordleGameRecord } from '../storage/db.ts';
import {
  buildWordleShareText,
  evaluateThaanaWordleGuess,
  getConsonantKeyStates,
  pickDailyWordleId,
  type TileStatus,
} from '../lib/wordle.ts';
import {
  EMPTY_WORDLE_INPUT,
  applyWordleBackspace,
  applyWordleConsonant,
  applyWordleFili,
  processWordleKeyDown,
  type WordleInputMode,
  type WordleInputState,
} from '../lib/wordleKeyboard.ts';
import { getMaleDateKey, getPreviousDateKey } from '../lib/date.ts';
import { segmentGraphemes, splitGrapheme } from '../lib/thaana.ts';
import { getUiDirection, t } from '../lib/labels.ts';
import {
  VirtualThaanaKeyboard,
  type VirtualKeyboardHandle,
} from '../components/VirtualThaanaKeyboard.tsx';
import {
  DEFAULT_GAME_STATS,
  getMetaValue,
  setMetaValue,
} from '../storage/db.ts';
import { triggerHaptic } from '../lib/native.ts';

interface Props {
  settings: UserSettings;
  gamePools: GamePools;
  getEntries: (ids: number[]) => Promise<DictionaryEntry[]>;
  checkWordleGuess: (
    word: string
  ) => Promise<{ valid: boolean; entry: DictionaryEntry | null }>;
  onInspectId: (id: number) => void;
  isOverlayOpen?: boolean;
}

function tileClasses(status?: TileStatus, filled?: boolean): string {
  switch (status) {
    case 'exact':
      return 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950';
    case 'present':
      return 'border-amber-500 bg-amber-500 text-white dark:border-amber-400 dark:bg-amber-400 dark:text-slate-950';
    case 'consonant':
      return 'border-sky-500 bg-sky-500/18 text-sky-900 ring-2 ring-sky-500/50 dark:border-sky-400 dark:bg-sky-400/20 dark:text-sky-100';
    case 'absent':
      return 'border-slate-300 bg-slate-200 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400';
    default:
      return filled
        ? 'border-[#0D6E6E] bg-white text-[#142126] dark:border-[#2DD4BF] dark:bg-[#132329] dark:text-[#F1F5F9]'
        : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#9BB0B8]';
  }
}

export function WordleGame({
  settings,
  gamePools,
  getEntries,
  checkWordleGuess,
  onInspectId,
  isOverlayOpen = false,
}: Props) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);
  const dateKey = getMaleDateKey();

  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [showWordleLegend, setShowWordleLegend] = useState(false);
  const [wordlePractice, setWordlePractice] = useState(false);
  const [wordleTarget, setWordleTarget] = useState<DictionaryEntry | null>(null);
  const [wordleInput, setWordleInput] = useState<WordleInputState>(EMPTY_WORDLE_INPUT);
  const wordleInputRef = useRef<WordleInputState>(EMPTY_WORDLE_INPUT);
  const [inputMode, setInputMode] = useState<WordleInputMode>('qwerty');
  const keyboardHandleRef = useRef<VirtualKeyboardHandle | null>(null);
  const submittingWordleRef = useRef(false);
  const [wordleGuesses, setWordleGuesses] = useState<string[]>([]);
  const [wordleEvals, setWordleEvals] = useState<TileStatus[][]>([]);
  const [wordleStatus, setWordleStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [wordleErr, setWordleErr] = useState<string | null>(null);
  const [wordleStats, setWordleStats] = useState<GameStats>(DEFAULT_GAME_STATS);

  const wordleTiles = wordleInput.tiles;
  const pendingIdx = wordleInput.pendingIdx;

  const commitWordleInput = useCallback((next: WordleInputState) => {
    wordleInputRef.current = next;
    setWordleInput(next);
  }, []);

  const flashVirtualKey = useCallback((key: string | null) => {
    keyboardHandleRef.current?.flashKey(key);
  }, []);

  const loadWordlePuzzle = useCallback(
    async (practice: boolean) => {
      setWordleErr(null);
      commitWordleInput(EMPTY_WORDLE_INPUT);

      const savedStats = await getMetaValue<GameStats>('wordle_stats');
      if (savedStats) setWordleStats(savedStats);

      if (!practice) {
        const dailyId = pickDailyWordleId(gamePools.wordle4AnswerIds, dateKey);
        const [target] = await getEntries([dailyId]);
        setWordleTarget(target ?? null);

        const saved = await getMetaValue<WordleGameRecord>(
          `daily_game_wordle_${dateKey}`
        );
        if (saved && saved.targetId === dailyId) {
          setWordleGuesses(saved.guesses);
          setWordleEvals(saved.evaluations);
          setWordleStatus(saved.status);
          return;
        }
        setWordleGuesses([]);
        setWordleEvals([]);
        setWordleStatus('playing');
      } else {
        const randId =
          gamePools.wordle4AnswerIds[
            Math.floor(Math.random() * gamePools.wordle4AnswerIds.length)
          ];
        const [target] = await getEntries([randId]);
        setWordleTarget(target ?? null);
        setWordleGuesses([]);
        setWordleEvals([]);
        setWordleStatus('playing');
      }
    },
    [commitWordleInput, dateKey, gamePools.wordle4AnswerIds, getEntries]
  );

  useEffect(() => {
    void loadWordlePuzzle(wordlePractice);
  }, [wordlePractice, loadWordlePuzzle]);

  const handleWordleConsonant = useCallback(
    (ch: string) => {
      if (wordleStatus !== 'playing') return;
      void triggerHaptic('light');
      setWordleErr(null);
      commitWordleInput(applyWordleConsonant(wordleInputRef.current, ch));
    },
    [wordleStatus, commitWordleInput]
  );

  const handleWordleFili = useCallback(
    (fili: string) => {
      if (wordleStatus !== 'playing') return;
      void triggerHaptic('light');
      setWordleErr(null);
      commitWordleInput(applyWordleFili(wordleInputRef.current, fili));
    },
    [wordleStatus, commitWordleInput]
  );

  const handleWordleBackspace = useCallback(() => {
    if (wordleStatus !== 'playing') return;
    void triggerHaptic('light');
    setWordleErr(null);
    commitWordleInput(applyWordleBackspace(wordleInputRef.current));
  }, [wordleStatus, commitWordleInput]);

  const handleInputModeChange = useCallback(
    (nextMode: WordleInputMode) => {
      setInputMode(nextMode);
      commitWordleInput({
        ...wordleInputRef.current,
        phoneticBuffer: wordleInputRef.current.tiles.join(''),
      });
    },
    [commitWordleInput]
  );

  const updateWordleStats = useCallback(
    async (won: boolean, isPractice: boolean) => {
      if (isPractice) return;
      const prev =
        (await getMetaValue<GameStats>('wordle_stats')) ?? { ...DEFAULT_GAME_STATS };
      if (prev.lastPlayedDate === dateKey) return;
      const prevDay = getPreviousDateKey(dateKey);
      const nextStreak = won
        ? prev.lastPlayedDate === prevDay
          ? prev.currentStreak + 1
          : 1
        : 0;
      const updated: GameStats = {
        played: prev.played + 1,
        won: prev.won + (won ? 1 : 0),
        currentStreak: nextStreak,
        maxStreak: Math.max(prev.maxStreak, nextStreak),
        lastPlayedDate: dateKey,
      };
      await setMetaValue('wordle_stats', updated);
      setWordleStats(updated);
    },
    [dateKey]
  );

  const handleWordleSubmit = useCallback(async () => {
    if (wordleStatus !== 'playing' || !wordleTarget || submittingWordleRef.current) return;
    const currentTiles = wordleInputRef.current.tiles;
    if (currentTiles.length !== 4) {
      void triggerHaptic('warning');
      setWordleErr(t('4 އަކުރު (ސިލަބަލް) ހަމަކުރޭ', 'Enter all 4 Thaana syllables', lang));
      return;
    }
    submittingWordleRef.current = true;
    try {
      const guessWord = currentTiles.join('');
      const check = await checkWordleGuess(guessWord);
      if (!check.valid) {
        void triggerHaptic('warning');
        setWordleErr(
          t('ރަދީފުގައި މި ލަފުޒެއް ނެތް (ފިލި ޗެކްކޮށްލާ)', 'Word not found in 4-syllable Radheef list', lang)
        );
        return;
      }

      const evalRow = evaluateThaanaWordleGuess(guessWord, wordleTarget.headword);
      const nextGuesses = [...wordleGuesses, guessWord];
      const nextEvals = [...wordleEvals, evalRow];
      const won = evalRow.every((s) => s === 'exact');
      const lost = !won && nextGuesses.length >= 6;
      const nextStatus: 'playing' | 'won' | 'lost' = won
        ? 'won'
        : lost
        ? 'lost'
        : 'playing';

      void triggerHaptic(won ? 'success' : 'medium');

      setWordleGuesses(nextGuesses);
      setWordleEvals(nextEvals);
      commitWordleInput(EMPTY_WORDLE_INPUT);
      setWordleStatus(nextStatus);

      if (!wordlePractice) {
        await setMetaValue(`daily_game_wordle_${dateKey}`, {
          dateKey,
          targetId: wordleTarget.id,
          guesses: nextGuesses,
          evaluations: nextEvals,
          status: nextStatus,
        } satisfies WordleGameRecord);
        if (nextStatus !== 'playing') {
          await updateWordleStats(won, false);
        }
      }
    } finally {
      submittingWordleRef.current = false;
    }
  }, [
    wordleStatus,
    wordleTarget,
    lang,
    checkWordleGuess,
    wordleGuesses,
    wordleEvals,
    commitWordleInput,
    wordlePractice,
    dateKey,
    updateWordleStats,
  ]);

  // Physical Keyboard Listener for Basle Wordle
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (isOverlayOpen || document.querySelector('[aria-modal="true"]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;

    const isEditableElement = (el: EventTarget | Element | null): boolean => {
      if (!(el instanceof Element)) return false;
      if (el instanceof HTMLElement && el.isContentEditable) return true;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    if (isEditableElement(e.target) || isEditableElement(document.activeElement)) {
      return;
    }

    const activeEl =
      document.activeElement instanceof Element ? document.activeElement : null;
    const inShellNav = Boolean(activeEl?.closest('header, nav, aside'));

    if (wordleStatus !== 'playing') return;

    if (e.key === 'Backspace') {
      e.preventDefault();
      handleWordleBackspace();
      flashVirtualKey('Backspace');
      return;
    }

    if (e.key === 'Enter') {
      if (inShellNav) return;
      if (
        activeEl instanceof HTMLButtonElement &&
        !activeEl.hasAttribute('data-vk-key') &&
        wordleInputRef.current.tiles.length === 0 &&
        activeEl.matches?.(':focus-visible')
      ) {
        return;
      }
      e.preventDefault();
      flashVirtualKey('Enter');
      void handleWordleSubmit();
      return;
    }

    if (e.key === ' ' && inShellNav) return;

    const result = processWordleKeyDown(wordleInputRef.current, inputMode, e.key);
    if (result.handled) {
      e.preventDefault();
      setWordleErr(null);
      commitWordleInput(result.next);
      flashVirtualKey(result.flashKey);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleShare = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setShareMsg(t('ނަތީޖާ ކޮޕީވެއްޖެ!', 'Result copied to clipboard!', lang));
      setTimeout(() => setShareMsg(null), 2500);
    } catch {
      setShareMsg(text);
    }
  };

  const consonantKeyStates = useMemo(
    () => getConsonantKeyStates(wordleGuesses, wordleEvals),
    [wordleGuesses, wordleEvals]
  );

  const segmentedGuesses = useMemo(
    () => wordleGuesses.map((w) => segmentGraphemes(w)),
    [wordleGuesses]
  );

  const pendingConsonant = useMemo(
    () =>
      pendingIdx !== null && wordleTiles[pendingIdx]
        ? splitGrapheme(wordleTiles[pendingIdx]).base
        : null,
    [pendingIdx, wordleTiles]
  );

  const keyboardHint =
    inputMode === 'qwerty'
      ? t(
          'ތާނަ ނުވަތަ QWERTY ކީބޯޑުން ލިޔެވޭނެ · ޗެކްކުރުމަށް Enter',
          'Type using Thaana or QWERTY keyboard · Enter to guess',
          lang
        )
      : t(
          'ފޮނެޓިކްކޮށް ލިޔެވޭނެ (dh, sh, aa · ސުކުން: Space) · ޗެކްކުރުމަށް Enter',
          'Type phonetically (dh, sh, th, aa · Space for sukun) · Enter to guess',
          lang
        );

  return (
    <section className="rounded-3xl border border-[#E4DCCE] bg-white p-2.5 sm:p-4 shadow-xs dark:border-[#213840] dark:bg-[#132329]">
      <div
        dir={textDir}
        className="mb-1.5 sm:mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div className="flex items-center gap-2 text-[#52636A] dark:text-[#9BB0B8]">
          <span className="inline-flex items-center gap-1 font-semibold text-[#142126] dark:text-[#F1F5F9]">
            <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            {t('ކުޅުނު:', 'Played:', lang)} {wordleStats.played} ·{' '}
            {t('މޮޅުވި:', 'Won:', lang)} {wordleStats.won} ·{' '}
            {t('ސްޓްރީކް:', 'Streak:', lang)} {wordleStats.currentStreak}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-expanded={showWordleLegend}
            onClick={() => setShowWordleLegend((v) => !v)}
            title={t('ކުލަތަކުގެ މާނަ', 'Color Guide', lang)}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-semibold transition ${
              showWordleLegend
                ? 'border-[#0D6E6E] bg-[#0D6E6E]/10 text-[#0D6E6E] dark:border-[#2DD4BF] dark:text-[#2DD4BF]'
                : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
            }`}
          >
            <Info className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('ކުލަތައް', 'Colors', lang)}</span>
          </button>
          <button
            type="button"
            onClick={() => setWordlePractice((v) => !v)}
            className={`cursor-pointer rounded-xl border px-2.5 py-1 text-[11px] sm:text-xs font-semibold transition ${
              wordlePractice
                ? 'border-[#D95D39] bg-[#D95D39]/12 text-[#B84524] dark:border-[#FB923C] dark:text-[#FB923C]'
                : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
            }`}
          >
            {wordlePractice
              ? t('ދުވަހުގެ ޕަޒަލްއަށް ދޭ', 'Back to Daily', lang)
              : t('ތަމްރީނު މޯޑު', 'Practice Mode', lang)}
          </button>
          {wordlePractice && (
            <button
              type="button"
              onClick={() => void loadWordlePuzzle(true)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#142126] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('އައު ލަފުޒެއް', 'New Word', lang)}</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Color Legend */}
      {showWordleLegend && (
        <div
          dir={textDir}
          className="mb-2.5 flex flex-wrap justify-center gap-x-3 gap-y-1 rounded-xl border border-[#E4DCCE]/80 bg-[#FAF7F2] px-3 py-1.5 text-[11px] text-[#52636A] dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#9BB0B8]"
        >
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-emerald-600" />
            {t('އަކުރާއި ފިލި ރަނގަޅު', 'Exact syllable', lang)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-amber-500" />
            {t('އެހެން ތަނެއްގައި', 'Wrong spot', lang)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded border border-sky-500 bg-sky-500/25" />
            {t('އަކުރު ރަނގަޅު، ފިލި ބަދަލު', 'Right consonant, wrong fili', lang)}
          </span>
        </div>
      )}

      {/* 6x4 Grid (RTL: first syllable on the right!) */}
      <div className="mx-auto mb-2 sm:mb-3 grid max-w-[244px] sm:max-w-[296px] gap-1 sm:gap-1.5" dir="rtl">
        {Array.from({ length: 6 }).map((_, rIdx) => {
          const isActiveRow =
            rIdx === wordleGuesses.length && wordleStatus === 'playing';
          const rowGraphemes =
            segmentedGuesses[rIdx] ?? (isActiveRow ? wordleTiles : []);
          const evalRow = wordleEvals[rIdx];

          return (
            <div key={rIdx} className="grid grid-cols-4 gap-1 sm:gap-1.5">
              {Array.from({ length: 4 }).map((__, cIdx) => {
                const tileText = rowGraphemes[cIdx] ?? '';
                const status = evalRow ? evalRow[cIdx] : undefined;
                const isPending = isActiveRow && pendingIdx === cIdx;
                return (
                  <div
                    key={cIdx}
                    className={`flex h-9.5 sm:h-12 items-center justify-center rounded-xl border-2 text-lg sm:text-2xl font-bold leading-normal transition ${tileClasses(
                      status,
                      Boolean(tileText)
                    )} ${isPending ? 'ring-2 ring-[#D95D39] dark:ring-[#FB923C]' : ''}`}
                  >
                    {tileText}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {wordleErr && (
        <p className="mb-3 text-center text-xs font-semibold text-rose-600 dark:text-rose-400">
          {wordleErr}
        </p>
      )}

      {/* Post-Game Result Banner */}
      {wordleStatus !== 'playing' && wordleTarget && (
        <div className="mb-5 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-4 text-center dark:border-[#213840] dark:bg-[#0F1E24]">
          <div className="text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
            {wordleStatus === 'won'
              ? t('މަރުޙަބާ! ލަފުޒު ހޯދައިފި!', 'Brilliant! You solved it!', lang)
              : t('ޖަވާބަކީ:', 'Answer:', lang)}
          </div>
          <button
            type="button"
            dir="rtl"
            onClick={() => onInspectId(wordleTarget.id)}
            className="font-display-thaana mt-1 cursor-pointer text-2xl font-bold text-[#0D6E6E] hover:underline dark:text-[#2DD4BF]"
          >
            {wordleTarget.headword}
          </button>
          <p dir="rtl" className="mt-1 text-xs text-[#52636A] dark:text-[#9BB0B8]">
            {wordleTarget.senses[0]}
          </p>
          {settings.showEnglish && wordleTarget.enGloss && (
            <p dir="ltr" className="mt-1 text-xs font-medium text-[#0D6E6E] dark:text-[#2DD4BF]">
              {wordleTarget.enGloss}
            </p>
          )}

          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() =>
                handleShare(
                  buildWordleShareText(
                    dateKey,
                    wordleEvals,
                    wordleStatus === 'won',
                    wordlePractice
                  )
                )
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-semibold text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]"
            >
              <Share2 className="h-4 w-4" />
              <span>{t('ނަތީޖާ ޝެއަރކުރޭ', 'Share Result', lang)}</span>
            </button>
            <button
              type="button"
              onClick={() => onInspectId(wordleTarget.id)}
              className="cursor-pointer rounded-xl border border-[#E4DCCE] bg-white px-4 py-2 text-xs font-semibold text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9]"
            >
              {t('ބަސްފޮތުން ބަލާ', 'Inspect Word', lang)}
            </button>
          </div>
          {shareMsg && (
            <p className="mt-2 text-xs font-medium text-[#0D6E6E] dark:text-[#2DD4BF]">
              {shareMsg}
            </p>
          )}
        </div>
      )}

      {/* Thaana Wordle Virtual Keyboard */}
      <VirtualThaanaKeyboard
        mode="wordle"
        lang={lang}
        keyStates={consonantKeyStates}
        pendingConsonant={pendingConsonant}
        flashHandleRef={keyboardHandleRef}
        inputMode={inputMode}
        onInputModeChange={handleInputModeChange}
        keyboardHint={keyboardHint}
        onChar={handleWordleConsonant}
        onFili={handleWordleFili}
        onBackspace={handleWordleBackspace}
        onSubmit={handleWordleSubmit}
        submitLabel={t('ޗެކްކުރޭ', 'Guess', lang)}
      />
    </section>
  );
}
