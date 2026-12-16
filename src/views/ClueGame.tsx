import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  HelpCircle,
  Keyboard,
  Lightbulb,
  RotateCcw,
  Share2,
  Trophy,
  X,
} from 'lucide-react';
import type { DictionaryEntry, GamePools, UserSettings } from '../types/dictionary.ts';
import type { ClueGameRecord, GameStats } from '../storage/db.ts';
import {
  buildClueShareText,
  pickClueDistractorIds,
  pickDailyClueId,
  redactHeadwordInClue,
} from '../lib/clueGame.ts';
import { getMaleDateKey, getPreviousDateKey } from '../lib/date.ts';
import { latinToThaanaPhonetic } from '../lib/thaana.ts';
import { formatCount, getUiDirection, t } from '../lib/labels.ts';
import { VirtualThaanaKeyboard } from '../components/VirtualThaanaKeyboard.tsx';
import { MetadataBadges } from '../components/MetadataBadges.tsx';
import {
  DEFAULT_GAME_STATS,
  getMetaValue,
  setMetaValue,
} from '../storage/db.ts';

interface Props {
  settings: UserSettings;
  gamePools: GamePools;
  getEntries: (ids: number[]) => Promise<DictionaryEntry[]>;
  autocomplete: (
    query: string,
    limit?: number
  ) => Promise<Array<{ id: number; headword: string; romanized: string }>>;
  onInspectId: (id: number) => void;
  isOverlayOpen?: boolean;
}

export function ClueGame({
  settings,
  gamePools,
  getEntries,
  autocomplete,
  onInspectId,
  isOverlayOpen = false,
}: Props) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);
  const dateKey = getMaleDateKey();

  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [cluePractice, setCluePractice] = useState(false);
  const [clueTarget, setClueTarget] = useState<DictionaryEntry | null>(null);
  const [clueChoices, setClueChoices] = useState<DictionaryEntry[]>([]);
  const [showChoices, setShowChoices] = useState(true);
  const [clueInput, setClueInput] = useState('');
  const [showClueKeyboard, setShowClueKeyboard] = useState(false);
  const clueInputWrapRef = useRef<HTMLDivElement>(null);
  const [clueAc, setClueAc] = useState<
    Array<{ id: number; headword: string; romanized: string }>
  >([]);
  const [clueGuesses, setClueGuesses] = useState<DictionaryEntry[]>([]);
  const [revealedClues, setRevealedClues] = useState(1);
  const [clueStatus, setClueStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [clueStats, setClueStats] = useState<GameStats>(DEFAULT_GAME_STATS);

  const loadCluePuzzle = useCallback(
    async (practice: boolean) => {
      setClueInput('');
      setClueAc([]);

      const savedStats = await getMetaValue<GameStats>('clue_stats');
      if (savedStats) setClueStats(savedStats);

      const targetId = practice
        ? gamePools.clueChallengeIds[
            Math.floor(Math.random() * gamePools.clueChallengeIds.length)
          ]
        : pickDailyClueId(gamePools.clueChallengeIds, dateKey);

      const seedKey = practice ? `p-${targetId}-${Date.now()}` : dateKey;
      const distractorIds = pickClueDistractorIds(
        gamePools.clueChallengeIds,
        targetId,
        seedKey,
        3
      );
      const loaded = await getEntries([targetId, ...distractorIds]);
      const target = loaded[0] ?? null;
      setClueTarget(target);

      const shuffled = [...loaded].sort(
        (a, b) => ((a.id * 2654435761) >>> 0) - ((b.id * 2654435761) >>> 0)
      );
      setClueChoices(shuffled);

      if (!practice) {
        const saved = await getMetaValue<ClueGameRecord>(
          `daily_game_clue_${dateKey}`
        );
        if (saved && saved.targetId === targetId) {
          const gEntries = saved.guesses.length
            ? await getEntries(saved.guesses)
            : [];
          setClueGuesses(gEntries);
          setRevealedClues(saved.revealedClues);
          setClueStatus(saved.status);
          return;
        }
      }

      setClueGuesses([]);
      setRevealedClues(1);
      setClueStatus('playing');
    },
    [dateKey, gamePools.clueChallengeIds, getEntries]
  );

  useEffect(() => {
    void loadCluePuzzle(cluePractice);
  }, [cluePractice, loadCluePuzzle]);

  // Debounced Autocomplete for Clue Challenge
  useEffect(() => {
    const q = clueInput.trim();
    if (!q || clueStatus !== 'playing') {
      setClueAc([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      autocomplete(q, 6).then((res) => {
        if (active) setClueAc(res);
      });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [clueInput, clueStatus, autocomplete]);

  const updateClueStats = useCallback(
    async (won: boolean, isPractice: boolean) => {
      if (isPractice) return;
      const prev =
        (await getMetaValue<GameStats>('clue_stats')) ?? { ...DEFAULT_GAME_STATS };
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
      await setMetaValue('clue_stats', updated);
      setClueStats(updated);
    },
    [dateKey]
  );

  const handleClueGuess = useCallback(
    async (entryId: number) => {
      if (clueStatus !== 'playing' || !clueTarget) return;
      if (clueGuesses.some((g) => g.id === entryId)) return;

      const [guessed] = await getEntries([entryId]);
      if (!guessed) return;

      const nextGuesses = [...clueGuesses, guessed];
      const won = guessed.id === clueTarget.id;
      const maxAttempts = Math.min(5, clueTarget.senses.length);
      const lost = !won && nextGuesses.length >= maxAttempts;
      const nextStatus: 'playing' | 'won' | 'lost' = won
        ? 'won'
        : lost
        ? 'lost'
        : 'playing';
      const nextClues =
        nextStatus === 'playing'
          ? Math.min(clueTarget.senses.length, revealedClues + 1)
          : clueTarget.senses.length;

      setClueGuesses(nextGuesses);
      setRevealedClues(nextClues);
      setClueStatus(nextStatus);
      setClueInput('');
      setClueAc([]);

      if (!cluePractice) {
        await setMetaValue(`daily_game_clue_${dateKey}`, {
          dateKey,
          targetId: clueTarget.id,
          guesses: nextGuesses.map((g) => g.id),
          revealedClues: nextClues,
          status: nextStatus,
        } satisfies ClueGameRecord);
        if (nextStatus !== 'playing') {
          await updateClueStats(won, false);
        }
      }
    },
    [
      clueStatus,
      clueTarget,
      clueGuesses,
      getEntries,
      revealedClues,
      cluePractice,
      dateKey,
      updateClueStats,
    ]
  );

  const handleClueNextRound = useCallback(() => {
    if (cluePractice) {
      void loadCluePuzzle(true);
    } else {
      setCluePractice(true);
    }
  }, [cluePractice, loadCluePuzzle]);

  // Physical Keyboard Listener for Maana Clue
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

    if (!clueTarget) return;

    if (clueStatus === 'playing') {
      if (showChoices && !e.shiftKey && ['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        const choice = clueChoices[idx];
        if (choice && !clueGuesses.some((g) => g.id === choice.id)) {
          e.preventDefault();
          void handleClueGuess(choice.id);
        }
        return;
      }

      if (e.key === 'h' || e.key === 'H') {
        if (revealedClues < clueTarget.senses.length) {
          e.preventDefault();
          setRevealedClues((c) => Math.min(clueTarget.senses.length, c + 1));
        }
        return;
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (inShellNav) return;
      if (
        activeEl instanceof HTMLButtonElement &&
        activeEl.closest('[data-clue-postgame-actions], [data-clue-headword]')
      ) {
        return;
      }
      e.preventDefault();
      handleClueNextRound();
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

  if (!clueTarget) return null;

  return (
    <section
      className={`rounded-3xl border border-[#E4DCCE] bg-white p-4 sm:p-6 shadow-xs dark:border-[#213840] dark:bg-[#132329] ${
        !showChoices && clueAc.length > 0 ? 'mb-20 sm:mb-0' : ''
      }`}
    >
      <div
        dir={textDir}
        className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div className="flex items-center gap-2 font-semibold text-[#142126] dark:text-[#F1F5F9]">
          <Trophy className="h-4 w-4 shrink-0 text-amber-500" />
          <span>
            {t('ކުޅުނު:', 'Played:', lang)} {clueStats.played} ·{' '}
            {t('މޮޅުވި:', 'Won:', lang)} {clueStats.won} ·{' '}
            {t('ސްޓްރީކް:', 'Streak:', lang)} {clueStats.currentStreak}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCluePractice((v) => !v)}
            className={`cursor-pointer rounded-xl border px-3 py-1.5 font-semibold transition ${
              cluePractice
                ? 'border-[#D95D39] bg-[#D95D39]/12 text-[#B84524] dark:border-[#FB923C] dark:text-[#FB923C]'
                : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]'
            }`}
          >
            {cluePractice
              ? t('ދުވަހުގެ ޕަޒަލްއަށް ދޭ', 'Back to Daily', lang)
              : t('ތަމްރީނު މޯޑު', 'Practice Mode', lang)}
          </button>
          {cluePractice && (
            <button
              type="button"
              onClick={() => void loadCluePuzzle(true)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1.5 font-semibold text-[#142126] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('އައު ޕަޒަލްއެއް', 'New Puzzle', lang)}</span>
            </button>
          )}
        </div>
      </div>

      {/* Hints & Metadata */}
      <div
        dir={textDir}
        className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-3 dark:border-[#213840] dark:bg-[#0F1E24]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <MetadataBadges entry={clueTarget} lang={lang} compact />
          <span className="thaana-pill rounded-full bg-[#0D6E6E]/12 px-2.5 text-xs font-semibold text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
            {lang === 'en'
              ? formatCount(clueTarget.graphemeCount, 'syllable')
              : `${clueTarget.graphemeCount} އަކުރު (ސިލަބަލް)`}
          </span>
        </div>
        <span className="text-xs font-semibold text-[#52636A] dark:text-[#9BB0B8]">
          {t('ފުރުޞަތު:', 'Attempts:', lang)}{' '}
          <span dir="ltr" className="inline-block">
            {clueGuesses.length} / {Math.min(5, clueTarget.senses.length)}
          </span>
        </span>
      </div>

      {/* Progressive Clues */}
      <div className="mb-5 space-y-2.5">
        {clueTarget.senses.slice(0, revealedClues).map((sense, idx) => (
          <div
            key={idx}
            dir="rtl"
            className="flex items-start gap-2.5 rounded-2xl border border-[#E4DCCE]/80 bg-[#FAF7F2]/60 p-3.5 text-sm sm:text-base text-[#142126] dark:border-[#213840] dark:bg-[#182C33]/60 dark:text-[#F1F5F9]"
          >
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0D6E6E] text-xs font-bold text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]">
              {idx + 1}
            </span>
            <span className="thaana-reading">
              {redactHeadwordInClue(sense, clueTarget.headword)}
            </span>
          </div>
        ))}

        {clueStatus === 'playing' && revealedClues < clueTarget.senses.length && (
          <button
            type="button"
            onClick={() =>
              setRevealedClues((c) => Math.min(clueTarget.senses.length, c + 1))
            }
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#0D6E6E] hover:underline dark:text-[#2DD4BF]"
          >
            <Lightbulb className="h-3.5 w-3.5" />
            <span>{t('އިތުރު މާނައެއް (ހިންޓް) ދައްކާ', 'Reveal another clue', lang)}</span>
            <kbd
              dir="ltr"
              className="hidden sm:inline-flex rounded border border-[#E4DCCE] bg-[#FAF7F2] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#52636A] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8]"
            >
              H
            </kbd>
          </button>
        )}
      </div>

      {/* Guess Mode: Multiple Choice OR Direct Autocomplete */}
      {clueStatus === 'playing' && (
        <div className="space-y-3.5">
          <div dir={textDir} className="flex items-center justify-between gap-2">
            <span className="min-w-0 text-xs font-semibold text-[#52636A] dark:text-[#9BB0B8]">
              {t('މި މާނަތަކާ ގުޅޭ ލަފުޒަކީ ކޮބާ؟', 'Which word matches these Radheef senses?', lang)}
            </span>
            <button
              type="button"
              onClick={() => setShowChoices((v) => !v)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-xs font-semibold text-[#0D6E6E] hover:bg-[#0D6E6E]/8 hover:underline dark:text-[#2DD4BF] dark:hover:bg-[#2DD4BF]/15"
            >
              <HelpCircle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {showChoices
                  ? t('އަމިއްލައަށް ލިޔެގެން ޖަވާބުދޭ', 'Type Answer Instead', lang)
                  : t('4 އިޚްތިޔާރު ދައްކާ', 'Show 4 Choices', lang)}
              </span>
            </button>
          </div>

          {showChoices ? (
            <div className="space-y-2.5">
              <div className="grid gap-2.5 sm:grid-cols-2">
                {clueChoices.map((choice, idx) => {
                  const alreadyGuessed = clueGuesses.some((g) => g.id === choice.id);
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      disabled={alreadyGuessed}
                      onClick={() => void handleClueGuess(choice.id)}
                      className={`cursor-pointer rounded-2xl border p-3.5 text-start transition ${
                        alreadyGuessed
                          ? 'border-rose-300 bg-rose-50/70 text-rose-700 opacity-60 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300'
                          : 'border-[#E4DCCE] bg-[#FAF7F2] hover:border-[#0D6E6E] hover:bg-[var(--bg-surface-hover)] dark:border-[#213840] dark:bg-[#182C33] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-lg font-bold text-[#142126] dark:text-[#F1F5F9]">
                            <span dir="rtl" className="inline-block">
                              {choice.headword}
                            </span>
                          </div>
                          {settings.showRomanization && (
                            <div className="font-mono text-xs text-[#52636A] dark:text-[#9BB0B8]" dir="ltr">
                              /{choice.romanized}/
                            </div>
                          )}
                        </div>
                        <kbd
                          dir="ltr"
                          className="hidden sm:inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[#E4DCCE] bg-white/90 font-mono text-[11px] font-semibold text-[#52636A] dark:border-[#213840] dark:bg-[#0F1E24] dark:text-[#9BB0B8]"
                        >
                          {idx + 1}
                        </kbd>
                      </div>
                    </button>
                  );
                })}
              </div>
              <p
                dir={textDir}
                className="hidden sm:block text-center text-[11px] font-medium text-[#52636A] dark:text-[#9BB0B8]"
              >
                {t(
                  'ކީބޯޑު: 1–4 ޖަވާބު ނެގުމަށް · H އިތުރު ހިންޓެއް',
                  'Keyboard: 1–4 to pick · H for next clue',
                  lang
                )}
              </p>
            </div>
          ) : (
            <div ref={clueInputWrapRef} className="space-y-2.5">
              <div
                dir={textDir}
                className="flex items-center gap-1.5 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1.5 focus-within:border-[#0D6E6E] dark:border-[#213840] dark:bg-[#0B161A] dark:focus-within:border-[#2DD4BF]"
              >
                <input
                  type="text"
                  dir="auto"
                  value={clueInput}
                  onFocus={() => {
                    clueInputWrapRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'center',
                    });
                  }}
                  onChange={(e) =>
                    setClueInput(
                      settings.phoneticImeEnabled
                        ? latinToThaanaPhonetic(e.target.value)
                        : e.target.value
                    )
                  }
                  placeholder={t(
                    'ތާނަ ނުވަތަ ލެޓިންއިން ލަފުޒު ލިޔޭ...',
                    'Type answer in Thaana or Latin...',
                    lang
                  )}
                  className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-base text-[#142126] placeholder:text-[#52636A] focus:outline-none dark:text-[#F1F5F9] dark:placeholder:text-[#9BB0B8]"
                />
                {clueInput && (
                  <button
                    type="button"
                    onClick={() => setClueInput('')}
                    aria-label="Clear answer"
                    className="cursor-pointer rounded-xl p-1.5 text-[#52636A] hover:bg-[#E4DCCE]/50 dark:text-[#9BB0B8] dark:hover:bg-[#213840]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowClueKeyboard((v) => !v)}
                  aria-label="Toggle Thaana keyboard"
                  aria-pressed={showClueKeyboard}
                  className={`cursor-pointer rounded-xl p-2 transition ${
                    showClueKeyboard
                      ? 'bg-[#0D6E6E] text-white dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                      : 'text-[#52636A] hover:bg-[#F2ECE1] dark:text-[#9BB0B8] dark:hover:bg-[#182C33]'
                  }`}
                >
                  <Keyboard className="h-4 w-4" />
                </button>
              </div>

              {clueAc.length > 0 && (
                <div className="max-h-56 divide-y divide-[#E4DCCE]/60 overflow-y-auto rounded-2xl border border-[#E4DCCE] bg-white shadow-md dark:divide-[#213840] dark:border-[#213840] dark:bg-[#182C33]">
                  {clueAc.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handleClueGuess(opt.id)}
                      className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-start hover:bg-[#F2ECE1] dark:hover:bg-[#213840]"
                    >
                      <span dir="rtl" className="font-bold text-[#142126] dark:text-[#F1F5F9]">
                        {opt.headword}
                      </span>
                      <span className="font-mono text-xs text-[#52636A] dark:text-[#9BB0B8]" dir="ltr">
                        /{opt.romanized}/
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {showClueKeyboard && (
                <VirtualThaanaKeyboard
                  mode="search"
                  lang={lang}
                  onChar={(ch) => setClueInput((prev) => prev + ch)}
                  onSpace={() => setClueInput((prev) => prev + ' ')}
                  onBackspace={() => setClueInput((prev) => prev.slice(0, -1))}
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Wrong Guesses Trail */}
      {clueGuesses.length > 0 && clueStatus === 'playing' && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {clueGuesses.map((g) => (
            <span
              key={g.id}
              dir="rtl"
              className="rounded-lg bg-rose-500/12 px-2.5 py-1 text-xs font-medium text-rose-700 line-through dark:text-rose-300"
            >
              {g.headword}
            </span>
          ))}
        </div>
      )}

      {/* Post-Game Result */}
      {clueStatus !== 'playing' && (
        <div className="mt-4 rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-4 text-center dark:border-[#213840] dark:bg-[#0F1E24]">
          <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>
              {clueStatus === 'won'
                ? t('ރަނގަޅު ޖަވާބު ހޯދައިފި!', 'Solved!', lang)
                : t('ރަނގަޅު ޖަވާބަކީ:', 'Correct Answer:', lang)}
            </span>
          </div>
          <div>
            <button
              type="button"
              data-clue-headword
              dir="rtl"
              onClick={() => onInspectId(clueTarget.id)}
              className="font-display-thaana mt-1 cursor-pointer text-2xl font-bold text-[#0D6E6E] hover:underline dark:text-[#2DD4BF]"
            >
              {clueTarget.headword}
            </button>
            {settings.showEnglish && clueTarget.enGloss && (
              <p dir="ltr" className="mt-1 text-xs font-medium text-[#52636A] dark:text-[#9BB0B8]">
                {clueTarget.enGloss}
              </p>
            )}
          </div>
          <div
            data-clue-postgame-actions
            className="mt-3 flex flex-wrap justify-center gap-2"
          >
            <button
              type="button"
              onClick={handleClueNextRound}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#D95D39] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#B84524] dark:bg-[#FB923C] dark:text-[#0B161A] dark:hover:bg-[#F97316]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>
                {cluePractice
                  ? t('އައު ޕަޒަލްއެއް', 'Next Round', lang)
                  : t('ތަމްރީނު ކުޅޭ (އައު ރައުންޑް)', 'Next Round (Practice)', lang)}
              </span>
              <kbd
                dir="ltr"
                className="hidden sm:inline-flex rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10px]"
              >
                Enter
              </kbd>
            </button>
            <button
              type="button"
              onClick={() =>
                handleShare(
                  buildClueShareText(
                    dateKey,
                    clueGuesses.length,
                    Math.min(5, clueTarget.senses.length),
                    clueStatus === 'won',
                    cluePractice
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
              onClick={() => onInspectId(clueTarget.id)}
              className="cursor-pointer rounded-xl border border-[#E4DCCE] bg-white px-4 py-2 text-xs font-semibold text-[#142126] dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9]"
            >
              {t('ބަސްފޮތުން ބަލާ', 'Inspect Word', lang)}
            </button>
          </div>
          <p
            dir={textDir}
            className="hidden sm:block mt-2 text-[11px] font-medium text-[#52636A] dark:text-[#9BB0B8]"
          >
            {t(
              'ދެން އޮތް ރައުންޑަށް ދިއުމަށް Enter ނުވަތަ Space ފިތާލާ',
              'Press Enter or Space for next round',
              lang
            )}
          </p>
          {shareMsg && (
            <p className="mt-2 text-xs font-medium text-[#0D6E6E] dark:text-[#2DD4BF]">
              {shareMsg}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
