import { memo } from 'react';
import { GitBranch, Link2, Share2, Star } from 'lucide-react';
import type {
  CategoryTag,
  DictionaryEntry,
  SearchResultItem,
  UiLanguage,
} from '../types/dictionary.ts';
import { getUiDirection, t } from '../lib/labels.ts';
import { EnglishSummary } from './EnglishSummary.tsx';
import { MetadataBadges } from './MetadataBadges.tsx';
import { SenseText } from './SenseText.tsx';

interface Props {
  entry: DictionaryEntry;
  matchMeta?: SearchResultItem;
  lang: UiLanguage;
  showRomanization: boolean;
  showEnglish: boolean;
  headwordSet: Set<string>;
  onInspectId: (id: number) => void;
  onInspectHeadword: (hw: string) => void;
  onShareEntry: (entry: DictionaryEntry) => void;
  onToggleCategory: (cat: CategoryTag) => void;
  isBookmarked?: boolean;
  onToggleBookmark?: (id: number) => void;
}

export const DictionaryResultCard = memo(function DictionaryResultCard({
  entry,
  matchMeta,
  lang,
  showRomanization,
  showEnglish,
  headwordSet,
  onInspectId,
  onInspectHeadword,
  onShareEntry,
  onToggleCategory,
  isBookmarked = false,
  onToggleBookmark,
}: Props) {
  const textDir = getUiDirection(lang);

  return (
    <article className="rounded-2xl border border-[#E4DCCE] bg-white p-4 sm:p-5 transition hover:border-[#0D6E6E]/45 dark:border-[#213840] dark:bg-[#132329] dark:hover:border-[#2DD4BF]/45">
      <div
        dir="rtl"
        className="flex flex-wrap items-start justify-between gap-2"
      >
        <div className="flex flex-wrap items-baseline gap-2">
          <button
            type="button"
            dir="rtl"
            onClick={() => onInspectId(entry.id)}
            className="font-display-thaana cursor-pointer text-right text-xl sm:text-2xl font-bold text-[#142126] transition hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]"
          >
            {entry.headword}
          </button>
          {showRomanization && entry.romanized && (
            <span
              className="font-mono text-xs text-[#52636A] dark:text-[#9BB0B8]"
              dir="ltr"
            >
              /{entry.romanized}/
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5" dir="ltr">
          {entry.familyIds.length > 0 && (
            <button
              type="button"
              onClick={() => onInspectId(entry.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#0D6E6E]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]"
            >
              <GitBranch className="h-3 w-3" />
              <span>{entry.familyIds.length}</span>
            </button>
          )}
          {entry.referencedInCount > 0 && (
            <button
              type="button"
              onClick={() => onInspectId(entry.id)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#F2ECE1] px-2 py-0.5 text-[11px] font-semibold text-[#52636A] hover:text-[#0D6E6E] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:text-[#2DD4BF]"
            >
              <Link2 className="h-3 w-3" />
              <span>{entry.referencedInCount}</span>
            </button>
          )}
          {onToggleBookmark && (
            <button
              type="button"
              aria-pressed={isBookmarked}
              aria-label={
                isBookmarked
                  ? t('ބުކްމާކުން ނަގާ', 'Remove bookmark', lang)
                  : t('ބުކްމާކް ކުރޭ', 'Bookmark word', lang)
              }
              title={
                isBookmarked
                  ? t('ބުކްމާކުން ނަގާ', 'Remove bookmark', lang)
                  : t('ބުކްމާކް ކުރޭ', 'Bookmark word', lang)
              }
              onClick={() => onToggleBookmark(entry.id)}
              className={`inline-flex cursor-pointer items-center justify-center rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                isBookmarked
                  ? 'border-amber-400/70 bg-amber-500/12 text-amber-700 hover:bg-amber-500/20 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/25'
                  : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#52636A] hover:border-amber-400 hover:text-amber-700 dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-amber-400 dark:hover:text-amber-300'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${
                  isBookmarked
                    ? 'fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400'
                    : ''
                }`}
              />
            </button>
          )}
          <button
            type="button"
            onClick={() => onShareEntry(entry)}
            title={t('ބަސް ކާޑު ޙިއްޞާކުރޭ', 'Share Word Card (PNG)', lang)}
            aria-label="Share Word Card"
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E4DCCE] bg-[#FAF7F2] px-2 py-1 text-[11px] font-semibold text-[#52636A] transition hover:border-[#0D6E6E] hover:text-[#0D6E6E] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:border-[#2DD4BF] dark:hover:text-[#2DD4BF]"
          >
            <Share2 className="h-3 w-3" />
            <span className="hidden sm:inline" dir={textDir}>
              {t('ކާޑު', 'Card', lang)}
            </span>
          </button>
        </div>
      </div>

      <div dir="rtl" className="mt-2">
        <MetadataBadges
          entry={entry}
          lang={lang}
          compact
          onSelectCategory={onToggleCategory}
        />
      </div>

      <EnglishSummary entry={entry} showEnglish={showEnglish} compact />

      <ol dir="rtl" className="mt-3 space-y-1.5">
        {entry.senses.slice(0, 3).map((sense, sIdx) => (
          <li
            key={sIdx}
            className="flex gap-2 text-sm sm:text-base text-[#142126] dark:text-[#F1F5F9]"
          >
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0D6E6E]/60 dark:bg-[#2DD4BF]/60" />
            <SenseText
              text={sense}
              currentHeadword={entry.headword}
              headwordSet={headwordSet}
              onSelectHeadword={onInspectHeadword}
            />
          </li>
        ))}
      </ol>

      {entry.senses.length > 3 && (
        <div dir="rtl" className="mt-2">
          <button
            type="button"
            dir={textDir}
            onClick={() => onInspectId(entry.id)}
            className="cursor-pointer text-xs font-semibold text-[#0D6E6E] hover:underline dark:text-[#2DD4BF]"
          >
            {t(
              `އިތުރު ${entry.senses.length - 3} މާނަ ދައްކާ...`,
              entry.senses.length - 3 === 1
                ? 'Show 1 more sense...'
                : `Show ${entry.senses.length - 3} more senses...`,
              lang
            )}
          </button>
        </div>
      )}

      {matchMeta?.matchType === 'definition' && matchMeta.snippet && (
        <p
          dir={textDir}
          className="mt-2 rounded-lg bg-[#F2ECE1]/60 px-2.5 py-1 text-xs text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]"
        >
          {t('މާނައިން ފެނުނު:', 'Matched in sense:', lang)}{' '}
          <span dir="rtl" className="inline-block">
            {matchMeta.snippet}
          </span>
        </p>
      )}

      {matchMeta?.matchType === 'english' &&
        matchMeta.snippet &&
        !showEnglish && (
          <p
            dir="ltr"
            className="mt-2 rounded-lg bg-[#F2ECE1]/60 px-2.5 py-1 text-xs text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]"
          >
            {t('އިނގިރޭސި މާނައިން ފެނުނު:', 'Matched in English:', lang)}{' '}
            {matchMeta.snippet}
          </p>
        )}
    </article>
  );
});
