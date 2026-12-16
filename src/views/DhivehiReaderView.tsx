import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  BookOpen,
  BookOpenText,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eraser,
  ExternalLink,
  ListChecks,
  Share2,
  Sparkles,
  Star,
  Type,
} from 'lucide-react';
import type { DictionaryEntry, UserSettings } from '../types/dictionary.ts';
import {
  SAMPLE_PASSAGES,
  type PassageAnalysisResult,
  type ResolvedToken,
} from '../lib/dhivehiMorph.ts';
import { getUiDirection, t } from '../lib/labels.ts';
import { EnglishSummary } from '../components/EnglishSummary.tsx';
import { MetadataBadges } from '../components/MetadataBadges.tsx';
import { SenseText } from '../components/SenseText.tsx';

export interface DhivehiReaderViewProps {
  settings: UserSettings;
  analyzePassage: (text: string) => Promise<PassageAnalysisResult>;
  bookmarkSet: Set<number>;
  srsSet: Set<number>;
  onToggleBookmark: (entryId: number) => void;
  onAddToSrs: (entryId: number) => void;
  onInspectId: (entryId: number) => void;
  onShareEntry: (entry: DictionaryEntry) => void;
}

type ReadingTextSize = 'normal' | 'large';

export function DhivehiReaderView({
  settings,
  analyzePassage,
  bookmarkSet,
  srsSet,
  onToggleBookmark,
  onAddToSrs,
  onInspectId,
  onShareEntry,
}: DhivehiReaderViewProps) {
  const lang = settings.uiLanguage;
  const textDir = getUiDirection(lang);

  const [text, setText] = useState<string>(SAMPLE_PASSAGES[0].text);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(
    SAMPLE_PASSAGES[0].id
  );
  const [analysis, setAnalysis] = useState<PassageAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [textSize, setTextSize] = useState<ReadingTextSize>('normal');
  const [selectedTokenIdx, setSelectedTokenIdx] = useState<number | null>(null);
  const [selectedEntryId, setSelectedEntryId] = useState<number | null>(null);
  const [vocabOpen, setVocabOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  const requestIdRef = useRef<number>(0);
  const debounceTimerRef = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const glossCardRef = useRef<HTMLDivElement>(null);

  const runAnalysis = useCallback(
    async (input: string, autoSelectFirst = false) => {
      const trimmed = input.trim();
      if (!trimmed) {
        requestIdRef.current += 1;
        setAnalysis(null);
        setSelectedTokenIdx(null);
        setSelectedEntryId(null);
        setAnalyzing(false);
        return;
      }

      const reqId = ++requestIdRef.current;
      setAnalyzing(true);
      try {
        const result = await analyzePassage(input);
        if (reqId !== requestIdRef.current) return;
        setAnalysis(result);

        if (autoSelectFirst) {
          const firstIdx = result.tokens.findIndex(
            (tok) => tok.isThaana && tok.entryId !== null
          );
          if (firstIdx >= 0) {
            setSelectedTokenIdx(firstIdx);
            setSelectedEntryId(result.tokens[firstIdx].entryId);
          } else {
            setSelectedTokenIdx(null);
            setSelectedEntryId(null);
          }
        } else {
          setSelectedEntryId((prevId) => {
            if (prevId !== null && result.entriesById[prevId]) {
              return prevId;
            }
            const firstIdx = result.tokens.findIndex(
              (tok) => tok.isThaana && tok.entryId !== null
            );
            if (firstIdx >= 0) {
              setSelectedTokenIdx(firstIdx);
              return result.tokens[firstIdx].entryId;
            }
            setSelectedTokenIdx(null);
            return null;
          });
        }
      } catch {
        if (reqId === requestIdRef.current) {
          setAnalysis(null);
        }
      } finally {
        if (reqId === requestIdRef.current) {
          setAnalyzing(false);
        }
      }
    },
    [analyzePassage]
  );

  // Analyze initial sample passage on mount
  useEffect(() => {
    void runAnalysis(SAMPLE_PASSAGES[0].text, true);
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, [runAnalysis]);

  const handleTextChange = (nextText: string) => {
    setText(nextText);
    const matchingSample = SAMPLE_PASSAGES.find((s) => s.text === nextText);
    setActiveSampleId(matchingSample ? matchingSample.id : null);

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }

    if (!nextText.trim()) {
      void runAnalysis('', false);
      return;
    }

    debounceTimerRef.current = window.setTimeout(() => {
      void runAnalysis(nextText, false);
    }, 220);
  };

  const handleSelectSample = (sample: (typeof SAMPLE_PASSAGES)[number]) => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setText(sample.text);
    setActiveSampleId(sample.id);
    void runAnalysis(sample.text, true);
  };

  const handleClear = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setText('');
    setActiveSampleId(null);
    setAnalysis(null);
    setSelectedTokenIdx(null);
    setSelectedEntryId(null);
    textareaRef.current?.focus();
  };

  const handleSelectToken = (idx: number, token: ResolvedToken) => {
    if (token.entryId === null) return;
    setSelectedTokenIdx(idx);
    setSelectedEntryId(token.entryId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.requestAnimationFrame(() => {
        glossCardRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      });
    }
  };

  const handleSelectVocabEntry = (entryId: number) => {
    setSelectedEntryId(entryId);
    if (analysis) {
      const idx = analysis.tokens.findIndex((tok) => tok.entryId === entryId);
      setSelectedTokenIdx(idx >= 0 ? idx : null);
    }
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.requestAnimationFrame(() => {
        glossCardRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      });
    }
  };

  const passageHeadwordToId = useMemo(() => {
    const map = new Map<string, number>();
    if (!analysis) return map;
    for (const id of analysis.uniqueEntryIds) {
      const entry = analysis.entriesById[id];
      if (entry) {
        map.set(entry.headword, entry.id);
      }
    }
    return map;
  }, [analysis]);

  const passageHeadwordSet = useMemo(
    () => new Set<string>(passageHeadwordToId.keys()),
    [passageHeadwordToId]
  );

  const selectedToken =
    analysis &&
    selectedTokenIdx !== null &&
    analysis.tokens[selectedTokenIdx]?.entryId === selectedEntryId
      ? analysis.tokens[selectedTokenIdx]
      : null;

  const selectedEntry: DictionaryEntry | null =
    analysis && selectedEntryId !== null
      ? analysis.entriesById[selectedEntryId] ?? null
      : null;

  const coveragePct =
    analysis && analysis.totalThaanaWords > 0
      ? Math.round((analysis.matchedWordCount / analysis.totalThaanaWords) * 100)
      : 0;

  const showLemmaBreakdown =
    Boolean(selectedToken && selectedEntry) &&
    (selectedToken?.matchKind === 'stem' ||
      selectedToken?.matchKind === 'prefix') &&
    selectedToken?.clean !== selectedEntry?.headword;

  const isBookmarked = selectedEntry ? bookmarkSet.has(selectedEntry.id) : false;
  const inSrs = selectedEntry ? srsSet.has(selectedEntry.id) : false;

  return (
    <section className="mx-auto max-w-5xl space-y-5">
      {/* Header & Input Card */}
      <div className="rounded-2xl border border-[#E4DCCE] bg-white p-4 sm:p-5 shadow-xs dark:border-[#213840] dark:bg-[#132329]">
        <div
          dir={textDir}
          className="flex flex-wrap items-start justify-between gap-3"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0D6E6E]/12 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
                <BookOpenText className="h-4 w-4" />
              </span>
              <h1 className="text-lg sm:text-xl font-bold text-[#142126] dark:text-[#F1F5F9]">
                {t('ދިވެހި ލިޔުން ކިޔާ', 'Dhivehi Reader', lang)}
              </h1>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-[#52636A] dark:text-[#9BB0B8]">
              {t(
                'ދިވެހި ލިޔުމެއް ޕޭސްޓްކޮށްލައްވާ — ކޮންމެ ބަހެއްގެ އަޞްލު ބަހާއި މާނަ ފަސޭހައިން ބައްލަވާލައްވާ.',
                'Paste any Dhivehi passage to resolve inflected suffixes to Radheef dictionary headwords and tap any word for instant glosses.',
                lang
              )}
            </p>
          </div>

          {text.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#52636A] transition hover:border-[#D95D39]/50 hover:text-[#D95D39] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#FB923C]/50 dark:hover:text-[#FB923C]"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span dir={textDir}>{t('ފޮހެލާ', 'Clear', lang)}</span>
            </button>
          )}
        </div>

        {/* Sample Passage Chips */}
        <div dir={textDir} className="mt-3.5">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#52636A] dark:text-[#9BB0B8]">
            {t('ނަމޫނާ ލިޔުންތައް:', 'Sample passages:', lang)}
          </div>
          <div className="flex flex-wrap gap-2">
            {SAMPLE_PASSAGES.map((sample) => {
              const isActive = activeSampleId === sample.id;
              return (
                <button
                  key={sample.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => handleSelectSample(sample)}
                  className={`thaana-pill inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                    isActive
                      ? 'border-[#0D6E6E] bg-[#0D6E6E] text-white shadow-xs dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                      : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E]/55 hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/55 dark:hover:text-[#2DD4BF]'
                  }`}
                >
                  <span dir={textDir}>
                    {lang === 'en' ? sample.titleEn : sample.titleDv}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* RTL Thaana Textarea */}
        <div className="mt-3.5">
          <label htmlFor="dhivehi-reader-input" className="sr-only">
            {t('ދިވެހި ލިޔުން', 'Dhivehi passage text', lang)}
          </label>
          <textarea
            id="dhivehi-reader-input"
            ref={textareaRef}
            dir="rtl"
            rows={4}
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            placeholder={t(
              'ދިވެހި ލިޔުމެއް މިތަނުގައި ލިޔުއްވާ ނުވަތަ ޕޭސްޓްކުރައްވާ...',
              'Paste or type a Dhivehi passage in Thaana script...',
              lang
            )}
            className="thaana-reading w-full resize-y rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2]/80 px-4 py-3 text-right text-base sm:text-lg text-[#142126] placeholder:text-[#52636A]/65 focus:border-[#0D6E6E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0D6E6E]/15 dark:border-[#213840] dark:bg-[#0B161A]/70 dark:text-[#F1F5F9] dark:placeholder:text-[#9BB0B8]/55 dark:focus:border-[#2DD4BF] dark:focus:bg-[#0F1E24] dark:focus:ring-[#2DD4BF]/15"
          />
        </div>
      </div>

      {/* Empty State */}
      {!analysis && !analyzing && (
        <div
          dir={textDir}
          className="rounded-2xl border border-dashed border-[#E4DCCE] bg-white/70 px-6 py-10 text-center dark:border-[#213840] dark:bg-[#132329]/60"
        >
          <BookOpen className="mx-auto h-8 w-8 text-[#0D6E6E]/60 dark:text-[#2DD4BF]/60" />
          <p className="mt-3 text-sm font-semibold text-[#142126] dark:text-[#F1F5F9]">
            {t(
              'ތަހުލީލުކުރާނެ ދިވެހި ލިޔުމެއް ނެތް',
              'Ready to read Dhivehi prose',
              lang
            )}
          </p>
          <p className="mt-1 text-xs text-[#52636A] dark:text-[#9BB0B8]">
            {t(
              'މަތީގައިވާ ނަމޫނާ ލިޔުމަކަށް ފިތާލައްވާ ނުވަތަ އަމިއްލަ ލިޔުމެއް ޕޭސްޓްކުރައްވާ.',
              'Tap one of the sample passages above or paste any Thaana text to begin.',
              lang
            )}
          </p>
        </div>
      )}

      {/* Main Reader Grid: Interactive Reading Canvas + Inline Word Gloss Card */}
      {analysis && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* Interactive RTL Faruma Reading Canvas */}
          <div className="rounded-2xl border border-[#E4DCCE] bg-white p-4 sm:p-5 shadow-xs dark:border-[#213840] dark:bg-[#132329] lg:col-span-7">
            {/* Toolbar: Coverage badge + Text Size Toggle */}
            <div
              dir={textDir}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4DCCE]/80 pb-3 dark:border-[#213840]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-[#52636A] dark:text-[#9BB0B8]">
                  {t('ކިޔާ ޞަފުޙާ', 'Reading Canvas', lang)}
                </span>
                <span
                  dir="ltr"
                  className="inline-flex items-center gap-1 rounded-full bg-[#0D6E6E]/12 px-2.5 py-0.5 font-mono text-xs font-bold text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]"
                >
                  <span>
                    {analysis.matchedWordCount}/{analysis.totalThaanaWords}
                  </span>
                  <span className="opacity-60">·</span>
                  <span>{coveragePct}%</span>
                </span>
                {analyzing && (
                  <span className="text-[11px] text-[#52636A] dark:text-[#9BB0B8]">
                    {t('ބަލަނީ...', 'Analyzing...', lang)}
                  </span>
                )}
              </div>

              {/* Normal | Large Text Size Toggle */}
              <div
                role="group"
                aria-label={t('އަކުރުގެ ބޮޑުމިން', 'Reading text size', lang)}
                className="inline-flex items-center rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] p-0.5 dark:border-[#213840] dark:bg-[#182C33]"
              >
                <span className="px-1.5 text-[#52636A] dark:text-[#9BB0B8]" aria-hidden="true">
                  <Type className="h-3.5 w-3.5" />
                </span>
                {(
                  [
                    { key: 'normal', dv: 'އާދައިގެ', en: 'Normal' },
                    { key: 'large', dv: 'ބޮޑު', en: 'Large' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={textSize === opt.key}
                    onClick={() => setTextSize(opt.key)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      textSize === opt.key
                        ? 'bg-[#0D6E6E] text-white shadow-xs dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : 'text-[#52636A] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    <span dir={textDir}>{t(opt.dv, opt.en, lang)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive RTL Tokens */}
            <div
              dir="rtl"
              lang="dv"
              className={`thaana-reading mt-4 whitespace-pre-wrap text-right text-[#142126] dark:text-[#F1F5F9] ${
                textSize === 'large'
                  ? 'text-2xl sm:text-[1.75rem] leading-[2.4]'
                  : 'text-lg sm:text-xl leading-[2.25]'
              }`}
            >
              {analysis.tokens.map((tok, idx) => {
                if (tok.isWhitespace) {
                  return <Fragment key={idx}>{tok.raw}</Fragment>;
                }

                if (!tok.isThaana) {
                  return (
                    <span
                      key={idx}
                      className="text-[#52636A] dark:text-[#9BB0B8]"
                    >
                      {tok.raw}
                    </span>
                  );
                }

                if (tok.entryId === null || tok.matchKind === 'none') {
                  return (
                    <span
                      key={idx}
                      className="text-[#52636A]/85 dark:text-[#9BB0B8]/80"
                    >
                      {tok.raw}
                    </span>
                  );
                }

                const startIdx = tok.raw.indexOf(tok.clean);
                const leadPunct = startIdx > 0 ? tok.raw.slice(0, startIdx) : '';
                const trailPunct =
                  startIdx >= 0
                    ? tok.raw.slice(startIdx + tok.clean.length)
                    : '';

                const isSelected =
                  selectedTokenIdx === idx ||
                  (selectedTokenIdx === null && selectedEntryId === tok.entryId);
                const isExact = tok.matchKind === 'exact';
                const tooltip =
                  !isExact && tok.matchedHeadword
                    ? tok.strippedSuffix
                      ? `${tok.clean} → ${tok.matchedHeadword} + ${tok.strippedSuffix}`
                      : `${tok.clean} → ${tok.matchedHeadword}`
                    : tok.matchedHeadword ?? undefined;

                return (
                  <Fragment key={idx}>
                    {leadPunct}
                    <button
                      type="button"
                      onClick={() => handleSelectToken(idx, tok)}
                      title={tooltip}
                      aria-pressed={isSelected}
                      className={`inline cursor-pointer rounded-md px-0.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6E6E] dark:focus-visible:ring-[#2DD4BF] ${
                        isSelected
                          ? 'bg-[#0D6E6E]/16 text-[#0D6E6E] ring-1 ring-[#0D6E6E]/40 dark:bg-[#2DD4BF]/20 dark:text-[#2DD4BF] dark:ring-[#2DD4BF]/50'
                          : isExact
                          ? 'underline decoration-[#0D6E6E]/55 decoration-solid decoration-[1.5px] underline-offset-[6px] hover:bg-[#0D6E6E]/10 hover:text-[#0D6E6E] dark:decoration-[#2DD4BF]/55 dark:hover:bg-[#2DD4BF]/15 dark:hover:text-[#2DD4BF]'
                          : 'underline decoration-[#0D6E6E]/65 decoration-dashed decoration-[1.5px] underline-offset-[6px] hover:bg-[#0D6E6E]/10 hover:text-[#0D6E6E] dark:decoration-[#2DD4BF]/70 dark:hover:bg-[#2DD4BF]/15 dark:hover:text-[#2DD4BF]'
                      }`}
                    >
                      {tok.clean}
                    </button>
                    {trailPunct}
                  </Fragment>
                );
              })}
            </div>

            {/* Subtle Legend */}
            <div
              dir={textDir}
              className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[#E4DCCE]/70 pt-3 text-[11px] text-[#52636A] dark:border-[#213840] dark:text-[#9BB0B8]"
            >
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-4 rounded-full bg-[#0D6E6E] dark:bg-[#2DD4BF]" />
                <span>{t('ސީދާ ބަސް', 'Exact headword', lang)}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-4 border-b-[1.5px] border-dashed border-[#0D6E6E] dark:border-[#2DD4BF]" />
                <span>{t('އަޞްލު ބަސް (އަކުރު ވަކިކުރެވިފައި)', 'Stem / inflected', lang)}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-[#52636A]/45 dark:bg-[#9BB0B8]/45" />
                <span>{t('ރަދީފުގައި ނެތް', 'Unmatched', lang)}</span>
              </span>
            </div>
          </div>

          {/* Inline Word Gloss Card */}
          <div
            ref={glossCardRef}
            className="rounded-2xl border border-[#E4DCCE] bg-white p-4 sm:p-5 shadow-xs dark:border-[#213840] dark:bg-[#132329] lg:sticky lg:top-20 lg:col-span-5"
          >
            {selectedEntry ? (
              <div>
                {/* Top Label */}
                <div
                  dir={textDir}
                  className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-[#52636A] dark:text-[#9BB0B8]"
                >
                  <span>{t('ބަހުގެ މާނަ', 'Word Gloss', lang)}</span>
                  {selectedToken && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        selectedToken.matchKind === 'exact'
                          ? 'bg-[#0D6E6E]/12 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                          : 'bg-[#D95D39]/14 text-[#B84524] dark:bg-[#FB923C]/15 dark:text-[#FB923C]'
                      }`}
                    >
                      {selectedToken.matchKind === 'exact'
                        ? t('ސީދާ', 'Exact', lang)
                        : selectedToken.matchKind === 'stem'
                        ? t('އަޞްލު ބަސް', 'Stem', lang)
                        : t('ފެށޭ ބައި', 'Prefix', lang)}
                    </span>
                  )}
                </div>

                {/* Headword + Romanized */}
                <div
                  dir="rtl"
                  className="flex flex-wrap items-baseline justify-between gap-2"
                >
                  <button
                    type="button"
                    dir="rtl"
                    onClick={() => onInspectId(selectedEntry.id)}
                    className="font-display-thaana cursor-pointer text-right text-2xl sm:text-3xl font-bold text-[#142126] transition hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]"
                  >
                    {selectedEntry.headword}
                  </button>
                  {settings.showRomanization && selectedEntry.romanized && (
                    <span
                      dir="ltr"
                      className="font-mono text-xs sm:text-sm text-[#52636A] dark:text-[#9BB0B8]"
                    >
                      /{selectedEntry.romanized}/
                    </span>
                  )}
                </div>

                {/* Lemma Breakdown Pill for Stem / Prefix Matches */}
                {showLemmaBreakdown && selectedToken && (
                  <div
                    dir="rtl"
                    className="thaana-pill mt-2.5 inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-[#0D6E6E]/25 bg-[#FAF7F2] px-3 text-xs sm:text-sm text-[#142126] dark:border-[#2DD4BF]/30 dark:bg-[#0F1E24] dark:text-[#F1F5F9]"
                  >
                    <span className="text-[#52636A] dark:text-[#9BB0B8]">
                      {selectedToken.clean}
                    </span>
                    <ArrowLeft
                      className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]"
                      aria-hidden="true"
                    />
                    <span className="font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
                      {selectedEntry.headword}
                    </span>
                    {selectedToken.strippedSuffix && (
                      <>
                        <span className="font-mono text-[#52636A] dark:text-[#9BB0B8]">
                          +
                        </span>
                        <span className="rounded-md bg-[#D95D39]/12 px-1.5 py-0.5 font-semibold text-[#B84524] dark:bg-[#FB923C]/15 dark:text-[#FB923C]">
                          {selectedToken.strippedSuffix}
                        </span>
                      </>
                    )}
                  </div>
                )}

                {/* Metadata Badges */}
                <div dir="rtl" className="mt-3">
                  <MetadataBadges entry={selectedEntry} lang={lang} compact />
                </div>

                {/* English Summary */}
                <EnglishSummary
                  entry={selectedEntry}
                  showEnglish={settings.showEnglish}
                  compact
                />

                {/* First 2 Radheef Senses */}
                <ol dir="rtl" className="mt-3.5 space-y-2">
                  {selectedEntry.senses.slice(0, 2).map((sense, sIdx) => (
                    <li
                      key={sIdx}
                      className="flex gap-2 text-sm sm:text-base text-[#142126] dark:text-[#F1F5F9]"
                    >
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0D6E6E]/65 dark:bg-[#2DD4BF]/65" />
                      <SenseText
                        text={sense}
                        currentHeadword={selectedEntry.headword}
                        headwordSet={passageHeadwordSet}
                        onSelectHeadword={(hw) => {
                          const targetId = passageHeadwordToId.get(hw);
                          if (targetId !== undefined) {
                            handleSelectVocabEntry(targetId);
                          }
                        }}
                      />
                    </li>
                  ))}
                </ol>

                {selectedEntry.senses.length > 2 && (
                  <div dir="rtl" className="mt-2">
                    <button
                      type="button"
                      dir={textDir}
                      onClick={() => onInspectId(selectedEntry.id)}
                      className="cursor-pointer text-xs font-semibold text-[#0D6E6E] hover:underline dark:text-[#2DD4BF]"
                    >
                      {t(
                        `އިތުރު ${selectedEntry.senses.length - 2} މާނަ ދައްކާ...`,
                        selectedEntry.senses.length - 2 === 1
                          ? 'View 1 more sense...'
                          : `View ${selectedEntry.senses.length - 2} more senses...`,
                        lang
                      )}
                    </button>
                  </div>
                )}

                {/* Action Buttons */}
                <div
                  dir={textDir}
                  className="mt-4 grid grid-cols-2 gap-2 border-t border-[#E4DCCE]/80 pt-3.5 dark:border-[#213840]"
                >
                  <button
                    type="button"
                    onClick={() => onToggleBookmark(selectedEntry.id)}
                    aria-pressed={isBookmarked}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      isBookmarked
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-300'
                        : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E]/55 hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF]/55 dark:hover:text-[#2DD4BF]'
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isBookmarked ? 'fill-current' : ''
                      }`}
                    />
                    <span>
                      {isBookmarked
                        ? t('ރައްކާކުރެވިފައި', 'Bookmarked', lang)
                        : t('ރައްކާކުރޭ', 'Bookmark', lang)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onAddToSrs(selectedEntry.id)}
                    disabled={inSrs}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      inSrs
                        ? 'cursor-default border-[#0D6E6E]/35 bg-[#0D6E6E]/12 text-[#0D6E6E] dark:border-[#2DD4BF]/40 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                        : 'cursor-pointer border-[#0D6E6E] bg-[#0D6E6E] text-white hover:bg-[#0A5A5A] dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]'
                    }`}
                  >
                    {inSrs ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {inSrs
                        ? t('މުރާޖަޢާ ލިސްޓުގައި', 'In Review Queue', lang)
                        : t('FSRS ގައި ދަސްކުރޭ', 'Study in FSRS', lang)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onShareEntry(selectedEntry)}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#52636A] transition hover:border-[#0D6E6E]/55 hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/55 dark:hover:text-[#2DD4BF]"
                  >
                    <Share2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('ކާޑު ޙިއްޞާކުރޭ', 'Share Card', lang)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onInspectId(selectedEntry.id)}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#52636A] transition hover:border-[#0D6E6E]/55 hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/55 dark:hover:text-[#2DD4BF]"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('ފުރިހަމަ ތަފްޞީލު', 'Full Inspector', lang)}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div dir={textDir} className="py-8 text-center">
                <BookOpen className="mx-auto h-7 w-7 text-[#0D6E6E]/55 dark:text-[#2DD4BF]/55" />
                <p className="mt-2.5 text-sm font-semibold text-[#142126] dark:text-[#F1F5F9]">
                  {t(
                    'މާނަ ބެއްލެވުމަށް ބަހަކަށް ފިތާލައްވާ',
                    'Tap any highlighted word',
                    lang
                  )}
                </p>
                <p className="mt-1 text-xs text-[#52636A] dark:text-[#9BB0B8]">
                  {t(
                    'ލިޔުމުގައި ފާހަގަކޮށްފައިވާ ކޮންމެ ބަހަކަށް ފިތާލުމުން ރަދީފުގެ މާނަ މިތަނުން ފެންނާނެ.',
                    'Its Radheef headword, suffix breakdown, English gloss, and study actions will appear here.',
                    lang
                  )}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Passage Vocabulary List */}
      {analysis && analysis.uniqueEntryIds.length > 0 && (
        <div className="rounded-2xl border border-[#E4DCCE] bg-white shadow-xs dark:border-[#213840] dark:bg-[#132329]">
          <button
            type="button"
            dir={textDir}
            aria-expanded={vocabOpen}
            onClick={() => setVocabOpen((open) => !open)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 sm:px-5 text-left transition hover:bg-[#FAF7F2]/70 dark:hover:bg-[#182C33]/60 rounded-2xl"
          >
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
              <span className="text-sm font-bold text-[#142126] dark:text-[#F1F5F9]">
                {t('ލިޔުމުގެ ބަސްކޮށާރު', 'Passage Vocabulary', lang)}
              </span>
              <span
                dir="ltr"
                className="rounded-full bg-[#F2ECE1] px-2 py-0.5 font-mono text-xs font-semibold text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]"
              >
                {analysis.uniqueEntryIds.length}
              </span>
            </div>
            <span className="text-[#52636A] dark:text-[#9BB0B8]">
              {vocabOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </button>

          {vocabOpen && (
            <div className="border-t border-[#E4DCCE]/80 px-3 py-3 sm:px-4 dark:border-[#213840]">
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {analysis.uniqueEntryIds.map((entryId) => {
                  const entry = analysis.entriesById[entryId];
                  if (!entry) return null;
                  const rowBookmarked = bookmarkSet.has(entry.id);
                  const rowInSrs = srsSet.has(entry.id);
                  const isRowSelected = selectedEntryId === entry.id;

                  return (
                    <li
                      key={entry.id}
                      className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition ${
                        isRowSelected
                          ? 'border-[#0D6E6E]/55 bg-[#0D6E6E]/6 dark:border-[#2DD4BF]/55 dark:bg-[#2DD4BF]/10'
                          : 'border-[#E4DCCE]/80 bg-[#FAF7F2]/60 hover:border-[#0D6E6E]/40 dark:border-[#213840] dark:bg-[#0F1E24]/70 dark:hover:border-[#2DD4BF]/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectVocabEntry(entry.id)}
                        className="min-w-0 flex-1 cursor-pointer text-right focus:outline-none"
                      >
                        <div
                          dir="rtl"
                          className="flex flex-wrap items-baseline gap-2"
                        >
                          <span className="font-display-thaana text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
                            {entry.headword}
                          </span>
                          {settings.showRomanization && entry.romanized && (
                            <span
                              dir="ltr"
                              className="font-mono text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                            >
                              /{entry.romanized}/
                            </span>
                          )}
                        </div>
                        {settings.showEnglish && entry.enGloss ? (
                          <div
                            dir="ltr"
                            className="mt-0.5 truncate text-left text-xs text-[#52636A] dark:text-[#9BB0B8]"
                          >
                            {entry.enGloss}
                          </div>
                        ) : entry.senses[0] ? (
                          <div
                            dir="rtl"
                            className="mt-0.5 truncate text-right text-xs text-[#52636A] dark:text-[#9BB0B8]"
                          >
                            {entry.senses[0]}
                          </div>
                        ) : null}
                      </button>

                      <div className="flex shrink-0 items-center gap-1" dir="ltr">
                        <button
                          type="button"
                          onClick={() => onToggleBookmark(entry.id)}
                          aria-pressed={rowBookmarked}
                          title={
                            rowBookmarked
                              ? t('ރައްކާކުރެވިފައި', 'Remove bookmark', lang)
                              : t('ރައްކާކުރޭ', 'Bookmark word', lang)
                          }
                          aria-label={`Bookmark ${entry.headword}`}
                          className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border transition ${
                            rowBookmarked
                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-300'
                              : 'border-[#E4DCCE] bg-white text-[#52636A] hover:border-[#0D6E6E]/50 hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF]/50 dark:hover:text-[#2DD4BF]'
                          }`}
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              rowBookmarked ? 'fill-current' : ''
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => onAddToSrs(entry.id)}
                          disabled={rowInSrs}
                          title={
                            rowInSrs
                              ? t('މުރާޖަޢާ ލިސްޓުގައި', 'In Review Queue', lang)
                              : t('FSRS ގައި ދަސްކުރޭ', 'Study in FSRS', lang)
                          }
                          aria-label={`Study ${entry.headword} in FSRS`}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                            rowInSrs
                              ? 'cursor-default border-[#0D6E6E]/35 bg-[#0D6E6E]/12 text-[#0D6E6E] dark:border-[#2DD4BF]/40 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                              : 'cursor-pointer border-[#E4DCCE] bg-white text-[#52636A] hover:border-[#0D6E6E] hover:bg-[#0D6E6E] hover:text-white dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF] dark:hover:bg-[#2DD4BF] dark:hover:text-[#0B161A]'
                          }`}
                        >
                          {rowInSrs ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default DhivehiReaderView;
