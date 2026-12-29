import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import {
  BookMarked,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FolderPlus,
  Layers,
  Link2,
  Pencil,
  Plus,
  Printer,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { DictionaryEntry, UiLanguage } from '../types/dictionary.ts';
import { getUiDirection, t } from '../lib/labels.ts';
import {
  MAX_COLLECTION_NAME_LEN,
  MAX_COLLECTION_WORDS,
  buildPrintableFlashcardHtml,
  buildSharedDeckUrl,
  exportCollectionToAnkiTsv,
  type CustomCollection,
  type SharedDeckPayload,
} from '../lib/collections.ts';
import { useOverlayDialog } from '../hooks/useOverlayDialog.ts';
import { triggerHaptic } from '../lib/native.ts';

export interface CollectionsManagerProps {
  collections: CustomCollection[];
  entriesById: Record<number, DictionaryEntry>;
  lang: UiLanguage;
  showRomanization: boolean;
  showEnglish: boolean;
  srsIds?: Set<number>;
  activeDailyDecks?: string[];
  onEnsureEntries?: (ids: number[]) => Promise<DictionaryEntry[] | void> | unknown;
  onCreateCollection: (name: string, description?: string) => void;
  onRenameCollection: (id: string, name: string, description?: string) => void;
  onDeleteCollection: (id: string) => void;
  onRemoveWord: (collectionId: string, entryId: number) => void;
  onInspectId: (entryId: number) => void;
  onStudyInFsrs: (entryIds: number[]) => void;
  onUseInDailyWords: (collectionId: string) => void;
}

export interface SharedDeckImportModalProps {
  open: boolean;
  payload: SharedDeckPayload | null;
  entries: DictionaryEntry[];
  loading?: boolean;
  lang: UiLanguage;
  showRomanization: boolean;
  showEnglish: boolean;
  onClose: () => void;
  onImport: (options: {
    name: string;
    entryIds: number[];
    addToFsrs: boolean;
  }) => void;
}

export interface AddToDeckPickerProps {
  open: boolean;
  entry: DictionaryEntry | null;
  collections: CustomCollection[];
  lang: UiLanguage;
  showRomanization: boolean;
  showEnglish: boolean;
  onClose: () => void;
  onToggleWord: (collectionId: string, entryId: number) => void;
  onCreateAndAdd: (name: string, entryId: number) => void;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printHtmlDocument(html: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const popup = window.open('', '_blank', 'noopener,noreferrer');
  if (popup && popup.document) {
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.focus();
    window.setTimeout(() => {
      try {
        popup.print();
      } catch {
        // User can use the built-in Print button in the opened window
      }
    }, 250);
    return;
  }

  // Fallback when popups are blocked: print via hidden iframe
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // Ignore print failures
      }
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    }, 250);
  } else if (iframe.parentNode) {
    iframe.parentNode.removeChild(iframe);
  }
}

export const INLINE_DECK_SEARCH_THRESHOLD = 6;

export function filterDeckEntryIds(
  entryIds: readonly number[],
  entriesById: Record<number, DictionaryEntry>,
  rawQuery: string
): number[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [...entryIds];
  const lower = trimmed.toLowerCase();
  return entryIds.filter((id) => {
    const entry = entriesById[id];
    if (!entry) return false;
    if (entry.headword.includes(trimmed)) return true;
    if (entry.romanized && entry.romanized.toLowerCase().includes(lower)) return true;
    if (entry.enGloss && entry.enGloss.toLowerCase().includes(lower)) return true;
    if (entry.enMeaning && entry.enMeaning.toLowerCase().includes(lower)) return true;
    return false;
  });
}

function toSafeFilenameSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'koshaaru-deck';
}

export function CollectionsManager({
  collections,
  entriesById,
  lang,
  showRomanization,
  showEnglish,
  srsIds,
  activeDailyDecks = [],
  onEnsureEntries,
  onCreateCollection,
  onRenameCollection,
  onDeleteCollection,
  onRemoveWord,
  onInspectId,
  onStudyInFsrs,
  onUseInDailyWords,
}: CollectionsManagerProps): ReactElement {
  const textDir = getUiDirection(lang);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');

  const [expandedId, setExpandedId] = useState<string | null>(
    () => collections[0]?.id ?? null
  );
  const [wordFilter, setWordFilter] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [copiedDeckId, setCopiedDeckId] = useState<string | null>(null);
  const [studiedDeckId, setStudiedDeckId] = useState<string | null>(null);
  const [busyExportDeckId, setBusyExportDeckId] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const feedbackTimerRef = useRef<number | null>(null);
  const pendingCreatePrevIdsRef = useRef<Set<string> | null>(null);

  // Reset inline word filter whenever switching expanded decks
  useEffect(() => {
    setWordFilter('');
  }, [expandedId]);

  // Auto-expand newly created custom deck as soon as it appears in collections
  useEffect(() => {
    const prevIds = pendingCreatePrevIdsRef.current;
    if (!prevIds) return;
    const newlyCreated = collections.find((col) => !prevIds.has(col.id));
    if (newlyCreated) {
      setExpandedId(newlyCreated.id);
      setWordFilter('');
      pendingCreatePrevIdsRef.current = null;
    }
  }, [collections]);

  const flashFeedback = (msg: string) => {
    setFeedbackMsg(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackMsg(null);
      feedbackTimerRef.current = null;
    }, 2600);
  };

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const expandedCollection = collections.find((c) => c.id === expandedId) ?? null;

  // Lazily load missing entry details for the currently expanded custom deck
  useEffect(() => {
    if (!expandedCollection || !onEnsureEntries) return;
    const missing = expandedCollection.entryIds.filter((id) => !entriesById[id]);
    if (missing.length > 0) {
      void onEnsureEntries(missing);
    }
  }, [
    expandedCollection?.id,
    expandedCollection?.entryIds.join(','),
    entriesById,
    onEnsureEntries,
  ]);

  const resolveDeckEntries = async (
    collection: CustomCollection
  ): Promise<DictionaryEntry[]> => {
    const missing = collection.entryIds.filter((id) => !entriesById[id]);
    const fetchedMap = new Map<number, DictionaryEntry>();
    if (missing.length > 0 && onEnsureEntries) {
      try {
        const result = await onEnsureEntries(missing);
        if (Array.isArray(result)) {
          for (const item of result) {
            if (item && typeof item.id === 'number') {
              fetchedMap.set(item.id, item);
            }
          }
        }
      } catch {
        // Proceed with cached entries
      }
    }
    const resolved: DictionaryEntry[] = [];
    for (const id of collection.entryIds) {
      const entry = entriesById[id] ?? fetchedMap.get(id);
      if (entry) resolved.push(entry);
    }
    return resolved;
  };

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    void triggerHaptic('light');
    pendingCreatePrevIdsRef.current = new Set(collections.map((c) => c.id));
    onCreateCollection(trimmed, newDescription.trim() || undefined);
    setNewName('');
    setNewDescription('');
    setShowCreateForm(false);
    flashFeedback(t('އައު ލިސްޓު ހެދިއްޖެ', 'New study deck created', lang));
  };

  const startEditing = (col: CustomCollection) => {
    setEditingId(col.id);
    setEditName(col.name);
    setEditDescription(col.description ?? '');
    setConfirmDeleteId(null);
  };

  const handleRenameSubmit = (e: FormEvent, colId: string) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed) return;
    void triggerHaptic('light');
    onRenameCollection(colId, trimmed, editDescription.trim());
    setEditingId(null);
    flashFeedback(t('ލިސްޓުގެ ނަން ބަދަލުކުރެވިއްޖެ', 'Deck updated', lang));
  };

  const handleCopyShareLink = async (col: CustomCollection) => {
    if (col.entryIds.length === 0) return;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://koshaaru.app';
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
    const url = buildSharedDeckUrl(origin, pathname, {
      name: col.name,
      entryIds: col.entryIds,
    });
    const ok = await copyTextToClipboard(url);
    if (ok) {
      void triggerHaptic('success');
      setCopiedDeckId(col.id);
      window.setTimeout(() => {
        setCopiedDeckId((curr) => (curr === col.id ? null : curr));
      }, 2200);
      flashFeedback(
        t('ޙިއްޞާކުރާ ލިންކު ކޮޕީވެއްޖެ!', 'Share link copied to clipboard!', lang)
      );
    }
  };

  const handleExportAnki = async (col: CustomCollection) => {
    if (col.entryIds.length === 0) return;
    setBusyExportDeckId(col.id);
    try {
      const entries = await resolveDeckEntries(col);
      if (entries.length === 0) {
        flashFeedback(
          t('ބަސްތައް ލޯޑުނުވޭ، އަލުން މަސައްކަތްކުރޭ', 'Words are still loading, please retry', lang)
        );
        return;
      }
      const tsv = exportCollectionToAnkiTsv(col.name, entries);
      const filename = `koshaaru-${toSafeFilenameSlug(col.name)}.tsv`;
      downloadTextFile(filename, tsv, 'text/tab-separated-values;charset=utf-8');
      void triggerHaptic('success');
      flashFeedback(t('Anki (.tsv) ޑައުންލޯޑްވެއްޖެ', 'Anki .tsv exported', lang));
    } finally {
      setBusyExportDeckId(null);
    }
  };

  const handlePrintFlashcards = async (col: CustomCollection) => {
    if (col.entryIds.length === 0) return;
    setBusyExportDeckId(col.id);
    try {
      const entries = await resolveDeckEntries(col);
      if (entries.length === 0) {
        flashFeedback(
          t('ބަސްތައް ލޯޑުނުވޭ، އަލުން މަސައްކަތްކުރޭ', 'Words are still loading, please retry', lang)
        );
        return;
      }
      const html = buildPrintableFlashcardHtml(col.name, entries, lang);
      void triggerHaptic('light');
      printHtmlDocument(html);
    } finally {
      setBusyExportDeckId(null);
    }
  };

  const handleStudyAll = (col: CustomCollection) => {
    if (col.entryIds.length === 0) return;
    void triggerHaptic('medium');
    onStudyInFsrs(col.entryIds);
    setStudiedDeckId(col.id);
    window.setTimeout(() => {
      setStudiedDeckId((curr) => (curr === col.id ? null : curr));
    }, 2000);
    flashFeedback(
      t('ލިސްޓުގެ ބަސްތައް FSRS އަށް ލެވިއްޖެ', 'Deck words queued in FSRS review', lang)
    );
  };

  return (
    <section dir={textDir} className="space-y-3.5">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E4DCCE] bg-white p-3.5 sm:p-4 dark:border-[#213840] dark:bg-[#132329]">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0D6E6E]/12 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
            <Layers className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display-thaana text-sm sm:text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
              {t('އަމިއްލަ ބަސް ލިސްޓުތައް', 'Custom Study Decks', lang)}
            </h2>
            <p className="text-xs text-[#52636A] dark:text-[#9BB0B8]">
              {t(
                'ބަސް ލިސްޓު ހަދައި، ޙިއްޞާކޮށް، Anki ނުވަތަ ޕްރިންޓަށް ނަގާ',
                'Organize words, share via ?deck= link, export to Anki, or print cards',
                lang
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
        >
          <FolderPlus className="h-4 w-4 shrink-0" />
          <span>{t('އައު ލިސްޓެއް ހަދާ', 'New Deck', lang)}</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedbackMsg && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-[#0D6E6E]/35 bg-[#0D6E6E]/10 px-3.5 py-2 text-xs font-semibold text-[#0D6E6E] dark:border-[#2DD4BF]/35 dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]"
        >
          <span>{feedbackMsg}</span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            aria-label={t('ބަންދުކުރޭ', 'Dismiss', lang)}
            className="cursor-pointer touch-manipulation rounded-lg p-0.5 transition hover:bg-[#0D6E6E]/15 dark:hover:bg-[#2DD4BF]/25"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Create Deck Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          className="space-y-3 rounded-2xl border border-[#0D6E6E]/40 bg-white p-4 shadow-xs dark:border-[#2DD4BF]/40 dark:bg-[#132329]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#0D6E6E] dark:text-[#2DD4BF]">
              {t('އައު ބަސް ލިސްޓެއް ހަދާ', 'Create New Study Deck', lang)}
            </span>
            <span
              dir="ltr"
              className="font-mono text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
            >
              {Array.from(newName.trim()).length}/{MAX_COLLECTION_NAME_LEN}
            </span>
          </div>

          <input
            type="text"
            value={newName}
            maxLength={MAX_COLLECTION_NAME_LEN}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t(
              'ލިސްޓުގެ ނަން (މިސާލު: ކަނޑުގެ ބަސްތައް)',
              'Deck name (e.g. Maritime Vocabulary)',
              lang
            )}
            className="w-full rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2 text-sm text-[#142126] placeholder:text-[#52636A]/70 focus:border-[#0D6E6E] focus:outline-none dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:placeholder:text-[#9BB0B8]/70 dark:focus:border-[#2DD4BF]"
            autoFocus
          />

          <input
            type="text"
            value={newDescription}
            maxLength={160}
            onChange={(e) => setNewDescription(e.target.value)}
            placeholder={t(
              'ކުރު ތަފްޞީލު (އިޚްތިޔާރީ)',
              'Short description (optional)',
              lang
            )}
            className="w-full rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2 text-xs text-[#142126] placeholder:text-[#52636A]/70 focus:border-[#0D6E6E] focus:outline-none dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:placeholder:text-[#9BB0B8]/70 dark:focus:border-[#2DD4BF]"
          />

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                setNewName('');
                setNewDescription('');
              }}
              className="cursor-pointer touch-manipulation rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#52636A] transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
            >
              {t('ކެންސަލް', 'Cancel', lang)}
            </button>
            <button
              type="submit"
              disabled={!newName.trim()}
              className="inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#095555] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('ލިސްޓު ހަދާ', 'Create Deck', lang)}</span>
            </button>
          </div>
        </form>
      )}

      {/* Empty State */}
      {collections.length === 0 ? (
        <div className="rounded-2xl border border-[#E4DCCE] bg-white p-7 text-center dark:border-[#213840] dark:bg-[#132329]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0D6E6E]/10 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
            <Layers className="h-6 w-6" />
          </div>
          <h3 className="font-display-thaana mt-3 text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
            {t('އަދި އަމިއްލަ ލިސްޓެއް ހެދިފައެއް ނުވެއެވެ.', 'No custom study decks yet', lang)}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#52636A] dark:text-[#9BB0B8]">
            {t(
              'އައު ލިސްޓެއް ހަދާލާފައި ބަސްފޮތުން ކޮންމެ ބަހެއްގެ ތަފްޞީލުން "ލިސްޓަށް ލާ" އަށް ފިތައިގެން ބަސްތައް އެއްކުރައްވާ.',
              'Create a deck here or tap "Add to Deck" in any word inspector to build custom study lists.',
              lang
            )}
          </p>
          {!showCreateForm && (
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="mt-4 inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
            >
              <FolderPlus className="h-4 w-4" />
              <span>{t('ފުރަތަމަ ލިސްޓު ހަދާ', 'Create Your First Deck', lang)}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {collections.map((col) => {
            const isExpanded = expandedId === col.id;
            const isEditing = editingId === col.id;
            const isDeleting = confirmDeleteId === col.id;
            const isEmpty = col.entryIds.length === 0;
            const isActiveDaily = activeDailyDecks.includes(`custom:${col.id}`);
            const isCopied = copiedDeckId === col.id;
            const isStudied = studiedDeckId === col.id;
            const isBusy = busyExportDeckId === col.id;
            const alreadyInSrsCount = srsIds
              ? col.entryIds.filter((id) => srsIds.has(id)).length
              : 0;
            const allInSrs = !isEmpty && alreadyInSrsCount === col.entryIds.length;

            return (
              <article
                key={col.id}
                className="overflow-hidden rounded-2xl border border-[#E4DCCE] bg-white shadow-xs dark:border-[#213840] dark:bg-[#132329]"
              >
                <div className="p-3.5 sm:p-4">
                  {/* Top Row: Title + Word Count + Edit/Delete/Expand */}
                  {isEditing ? (
                    <form
                      onSubmit={(e) => handleRenameSubmit(e, col.id)}
                      className="space-y-2.5"
                    >
                      <input
                        type="text"
                        value={editName}
                        maxLength={MAX_COLLECTION_NAME_LEN}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full rounded-xl border border-[#0D6E6E] bg-[#FAF7F2] px-3 py-1.5 text-sm font-semibold text-[#142126] focus:outline-none dark:border-[#2DD4BF] dark:bg-[#182C33] dark:text-[#F1F5F9]"
                        autoFocus
                      />
                      <input
                        type="text"
                        value={editDescription}
                        maxLength={160}
                        onChange={(e) => setEditDescription(e.target.value)}
                        placeholder={t('ތަފްޞީލު (އިޚްތިޔާރީ)', 'Description (optional)', lang)}
                        className="w-full rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#142126] focus:border-[#0D6E6E] focus:outline-none dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="cursor-pointer touch-manipulation rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1 text-xs font-semibold text-[#52636A] transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
                        >
                          {t('ކެންސަލް', 'Cancel', lang)}
                        </button>
                        <button
                          type="submit"
                          disabled={!editName.trim()}
                          className="cursor-pointer touch-manipulation rounded-xl bg-[#0D6E6E] px-3.5 py-1 text-xs font-semibold text-white transition hover:bg-[#095555] disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
                        >
                          {t('ރައްކާކުރޭ', 'Save', lang)}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId((curr) => (curr === col.id ? null : col.id))
                        }
                        className="min-w-0 flex-1 cursor-pointer touch-manipulation rounded-xl px-1 py-0.5 text-start transition hover:bg-[#F2ECE1]/60 dark:hover:bg-[#1E3640]/60"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display-thaana break-words text-base font-bold text-[#142126] dark:text-[#F1F5F9]">
                            {col.name}
                          </h3>
                          <span
                            dir="ltr"
                            className="inline-flex items-center rounded-full bg-[#F2ECE1] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]"
                          >
                            {col.entryIds.length}/{MAX_COLLECTION_WORDS}
                          </span>
                          {isActiveDaily && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#D95D39]/12 px-2 py-0.5 text-[11px] font-semibold text-[#B84524] dark:bg-[#FB923C]/15 dark:text-[#FB923C]">
                              <Sparkles className="h-3 w-3 shrink-0" />
                              <span>{t('ދުވަހުގެ ބަހުގައި', 'In Daily', lang)}</span>
                            </span>
                          )}
                        </div>
                        {col.description && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-[#52636A] dark:text-[#9BB0B8]">
                            {col.description}
                          </p>
                        )}
                      </button>

                      <div className="flex shrink-0 items-center gap-1" dir="ltr">
                        <button
                          type="button"
                          onClick={() => startEditing(col)}
                          aria-label={t('ނަން ބަދަލުކުރޭ', 'Rename deck', lang)}
                          title={t('ނަން ބަދަލުކުރޭ', 'Rename deck', lang)}
                          className="cursor-pointer touch-manipulation rounded-xl p-1.5 text-[#52636A] transition hover:bg-[#F2ECE1] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteId((curr) => (curr === col.id ? null : col.id))
                          }
                          aria-label={t('ފޮހެލާ', 'Delete deck', lang)}
                          title={t('ފޮހެލާ', 'Delete deck', lang)}
                          className="cursor-pointer touch-manipulation rounded-xl p-1.5 text-[#52636A] transition hover:bg-rose-50 hover:text-rose-600 dark:text-[#9BB0B8] dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId((curr) => (curr === col.id ? null : col.id))
                          }
                          aria-expanded={isExpanded}
                          aria-label={
                            isExpanded
                              ? t('ބަސްތައް ފޮރުވާ', 'Collapse deck', lang)
                              : t('ބަސްތައް ދައްކާ', 'Expand deck', lang)
                          }
                          className="cursor-pointer touch-manipulation rounded-xl p-1.5 text-[#52636A] transition hover:bg-[#F2ECE1] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Delete Confirmation */}
                  {isDeleting && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs dark:border-rose-500/40 dark:bg-rose-950/35">
                      <span className="font-semibold text-rose-800 dark:text-rose-200">
                        {t(
                          'މި ލިސްޓު ފޮހެލަން ޔަޤީންތަ؟ (ބަސްތައް ރަދީފަކުން ނުފޮހެވޭނެ)',
                          'Delete this custom deck? (Your FSRS cards stay intact)',
                          lang
                        )}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="cursor-pointer touch-manipulation rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-semibold text-[#52636A] transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
                        >
                          {t('ކެންސަލް', 'Cancel', lang)}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void triggerHaptic('warning');
                            onDeleteCollection(col.id);
                            setConfirmDeleteId(null);
                            if (expandedId === col.id) setExpandedId(null);
                          }}
                          className="cursor-pointer touch-manipulation rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white transition hover:bg-rose-700 dark:bg-rose-500 dark:hover:bg-rose-600"
                        >
                          {t('ފޮހެލާ', 'Delete', lang)}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Deck Action Buttons */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={isEmpty || allInSrs}
                      onClick={() => handleStudyAll(col)}
                      className={`inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        allInSrs || isStudied
                          ? 'border border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'bg-[#0D6E6E] text-white hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]'
                      }`}
                    >
                      {allInSrs || isStudied ? (
                        <Check className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <BookMarked className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        {allInSrs
                          ? t('ހުރިހާ ބަސް FSRS ގައި', 'All in FSRS', lang)
                          : isStudied
                            ? t('FSRS އަށް ލެވިއްޖެ', 'Added to FSRS', lang)
                            : t('ހުރިހާ ބަސް FSRS އަށް', 'Study All in FSRS', lang)}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isEmpty}
                      onClick={() => {
                        void triggerHaptic('light');
                        onUseInDailyWords(col.id);
                      }}
                      className={`inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        isActiveDaily
                          ? 'border-[#D95D39]/50 bg-[#D95D39]/12 text-[#B84524] hover:bg-[#D95D39]/20 dark:border-[#FB923C]/50 dark:bg-[#FB923C]/15 dark:text-[#FB923C] dark:hover:bg-[#FB923C]/25'
                          : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E] hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D95D39] dark:text-[#FB923C]" />
                      <span>
                        {isActiveDaily
                          ? t('ދުވަހުގެ ބަހުގައި ޙަރަކާތްތެރި', 'Active in Daily Words', lang)
                          : t('ދުވަހުގެ ބަހުގައި ބޭނުންކުރޭ', 'Use in Daily Words', lang)}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isEmpty}
                      onClick={() => void handleCopyShareLink(col)}
                      className={`inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        isCopied
                          ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:border-[#0D6E6E] hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]'
                      }`}
                    >
                      {isCopied ? (
                        <Check className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
                      )}
                      <span>
                        {isCopied
                          ? t('ލިންކު ކޮޕީވެއްޖެ', 'Copied Link', lang)
                          : t('ޙިއްޞާ ލިންކު', 'Copy Share Link', lang)}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isEmpty || isBusy}
                      onClick={() => void handleExportAnki(col)}
                      className="inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:bg-[#F2ECE1] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]"
                    >
                      <Download className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
                      <span>{t('Anki (.tsv)', 'Anki .tsv', lang)}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isEmpty || isBusy}
                      onClick={() => void handlePrintFlashcards(col)}
                      className="inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:bg-[#F2ECE1] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]"
                    >
                      <Printer className="h-3.5 w-3.5 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
                      <span>{t('ފްލޭޝްކާޑު ޕްރިންޓް', 'Print Cards', lang)}</span>
                    </button>
                  </div>
                </div>

                {/* Expanded Word List */}
                {isExpanded && (() => {
                  const showInlineSearch = col.entryIds.length >= INLINE_DECK_SEARCH_THRESHOLD;
                  const trimmedFilter = wordFilter.trim();
                  const filteredIds = showInlineSearch
                    ? filterDeckEntryIds(col.entryIds, entriesById, wordFilter)
                    : col.entryIds;

                  return (
                    <div className="space-y-2.5 border-t border-[#E4DCCE]/80 bg-[#FAF7F2]/70 p-3.5 sm:p-4 dark:border-[#213840] dark:bg-[#0B161A]/50">
                      {isEmpty ? (
                        <p className="py-2 text-center text-xs text-[#52636A] dark:text-[#9BB0B8]">
                          {t(
                            'މި ލިސްޓުގައި އަދި ބަހެއް ނެތް. ބަސްފޮތުން ބަހެއް ހުޅުވައި "ލިސްޓަށް ލާ" އަށް ފިތައިގެން އިތުރުކުރައްވާ.',
                            'No words in this deck yet. Open any word in the dictionary and tap "Add to Deck".',
                            lang
                          )}
                        </p>
                      ) : (
                        <>
                          {showInlineSearch && (
                            <div className="flex items-center gap-2 rounded-xl border border-[#E4DCCE] bg-white px-3 py-1.5 focus-within:border-[#0D6E6E] dark:border-[#213840] dark:bg-[#132329] dark:focus-within:border-[#2DD4BF]">
                              <Search className="h-3.5 w-3.5 shrink-0 text-[#52636A] dark:text-[#9BB0B8]" />
                              <input
                                type="text"
                                value={wordFilter}
                                onChange={(e) => setWordFilter(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape' && wordFilter) {
                                    e.stopPropagation();
                                    setWordFilter('');
                                  }
                                }}
                                aria-label={t('ލިސްޓުގެ ބަސްތައް ހޯދާ', 'Filter words in this deck', lang)}
                                placeholder={t(
                                  'މި ލިސްޓުން ބަހެއް ހޯދާ (ދިވެހި، ލެޓިން ނުވަތަ އިނގިރޭސި)...',
                                  'Filter words in deck (Thaana, romanized, or English)...',
                                  lang
                                )}
                                className="min-w-0 flex-1 bg-transparent text-xs text-[#142126] placeholder:text-[#52636A]/75 focus:outline-none dark:text-[#F1F5F9] dark:placeholder:text-[#9BB0B8]/70"
                              />
                              {trimmedFilter && (
                                <span
                                  dir="ltr"
                                  className="shrink-0 rounded-md bg-[#F2ECE1] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#52636A] dark:bg-[#182C33] dark:text-[#9BB0B8]"
                                >
                                  {filteredIds.length}/{col.entryIds.length}
                                </span>
                              )}
                              {wordFilter && (
                                <button
                                  type="button"
                                  onClick={() => setWordFilter('')}
                                  aria-label={t('ހޯދުން ފޮހެލާ', 'Clear filter', lang)}
                                  title={t('ހޯދުން ފޮހެލާ', 'Clear filter', lang)}
                                  className="shrink-0 cursor-pointer touch-manipulation rounded-lg p-1 text-[#52636A] transition hover:bg-[#F2ECE1] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}

                          {filteredIds.length === 0 ? (
                            <div className="rounded-xl border border-[#E4DCCE] bg-white px-4 py-5 text-center dark:border-[#213840] dark:bg-[#132329]">
                              <p className="text-xs font-medium text-[#52636A] dark:text-[#9BB0B8]">
                                {t(
                                  'މި ހޯދުމާ ގުޅޭ ބަހެއް މި ލިސްޓުން ނުފެނުނު.',
                                  'No matching words found in this deck.',
                                  lang
                                )}
                              </p>
                              <button
                                type="button"
                                onClick={() => setWordFilter('')}
                                className="mt-2.5 inline-flex cursor-pointer touch-manipulation items-center gap-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#142126] transition hover:border-[#0D6E6E] hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:border-[#2DD4BF] dark:hover:bg-[#1E3640]"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>{t('ހޯދުން ފޮހެލާ', 'Clear filter', lang)}</span>
                              </button>
                            </div>
                          ) : (
                            <div className="grid gap-2 sm:grid-cols-2">
                              {filteredIds.map((id) => {
                                const entry = entriesById[id];
                                return (
                                  <div
                                    key={id}
                                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E4DCCE] bg-white px-3 py-2.5 transition hover:border-[#0D6E6E]/45 dark:border-[#213840] dark:bg-[#132329] dark:hover:border-[#2DD4BF]/45 dark:hover:bg-[#182C33]"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => onInspectId(id)}
                                      className="min-w-0 flex-1 cursor-pointer touch-manipulation text-start"
                                    >
                                      <div className="font-bold text-[#142126] transition hover:text-[#0D6E6E] dark:text-[#F1F5F9] dark:hover:text-[#2DD4BF]">
                                        {entry ? (
                                          <span dir="rtl" className="inline-block">
                                            {entry.headword}
                                          </span>
                                        ) : (
                                          <span
                                            aria-label="Loading word"
                                            className="inline-block h-4 w-20 animate-pulse rounded bg-[#E4DCCE]/70 align-middle dark:bg-[#213840]"
                                          />
                                        )}
                                      </div>
                                      {entry && (
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#52636A] dark:text-[#9BB0B8]">
                                          {showRomanization && entry.romanized && (
                                            <span dir="ltr" className="font-mono text-[11px]">
                                              /{entry.romanized}/
                                            </span>
                                          )}
                                          {showEnglish && entry.enGloss && (
                                            <span
                                              dir="ltr"
                                              className="truncate text-[11px] font-medium text-[#0D6E6E] dark:text-[#2DD4BF]"
                                            >
                                              {entry.enGloss}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => onRemoveWord(col.id, id)}
                                      aria-label={t('ލިސްޓުން ނަގާ', 'Remove word from deck', lang)}
                                      title={t('ލިސްޓުން ނަގާ', 'Remove word from deck', lang)}
                                      className="shrink-0 cursor-pointer touch-manipulation rounded-lg p-1.5 text-[#52636A] transition hover:bg-rose-50 hover:text-rose-600 dark:text-[#9BB0B8] dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })()}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function SharedDeckImportModal({
  open,
  payload,
  entries,
  loading = false,
  lang,
  showRomanization,
  showEnglish,
  onClose,
  onImport,
}: SharedDeckImportModalProps): ReactElement | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [deckName, setDeckName] = useState('');
  const [addToFsrs, setAddToFsrs] = useState(true);

  useOverlayDialog(open && Boolean(payload), onClose, dialogRef);

  useEffect(() => {
    if (open && payload) {
      setDeckName(payload.name);
      setAddToFsrs(true);
    }
  }, [open, payload]);

  if (!open || !payload) return null;

  const textDir = getUiDirection(lang);
  const resolvedIds = entries.map((e) => e.id);
  const missingCount = Math.max(0, payload.entryIds.length - entries.length);
  const canImport = !loading && deckName.trim().length > 0 && resolvedIds.length > 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canImport) return;
    void triggerHaptic('success');
    onImport({
      name: deckName.trim(),
      entryIds: resolvedIds,
      addToFsrs,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shared-deck-modal-title"
      className="safe-modal-frame fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-[2px]"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        tabIndex={-1}
        dir="ltr"
        className="relative z-10 flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#E4DCCE] bg-[#FAF7F2] shadow-2xl focus:outline-none dark:border-[#213840] dark:bg-[#0B161A]"
      >
        {/* Header */}
        <div
          dir={textDir}
          className="flex items-center justify-between gap-2 border-b border-[#E4DCCE] bg-white/90 px-5 py-3.5 dark:border-[#213840] dark:bg-[#132329]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0D6E6E]/12 text-[#0D6E6E] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]">
              <Layers className="h-4 w-4" />
            </div>
            <h2
              id="shared-deck-modal-title"
              className="font-display-thaana truncate text-base sm:text-lg font-bold text-[#142126] dark:text-[#F1F5F9]"
            >
              {t('ޙިއްޞާކުރި ބަސް ލިސްޓު', 'Shared Study Deck', lang)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('ބަންދުކުރޭ', 'Close', lang)}
            className="cursor-pointer touch-manipulation rounded-xl p-1.5 text-[#52636A] transition hover:bg-[#F2ECE1] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form & Preview */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div dir={textDir} className="flex-1 space-y-4 overflow-y-auto p-5">
            {/* Editable Deck Name */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="shared-deck-name-input"
                  className="text-xs font-semibold text-[#142126] dark:text-[#F1F5F9]"
                >
                  {t('ލިސްޓުގެ ނަން', 'Deck Name', lang)}
                </label>
                <span
                  dir="ltr"
                  className="font-mono text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                >
                  {Array.from(deckName.trim()).length}/{MAX_COLLECTION_NAME_LEN}
                </span>
              </div>
              <input
                id="shared-deck-name-input"
                type="text"
                value={deckName}
                maxLength={MAX_COLLECTION_NAME_LEN}
                onChange={(e) => setDeckName(e.target.value)}
                className="w-full rounded-xl border border-[#E4DCCE] bg-white px-3.5 py-2 text-sm font-semibold text-[#142126] focus:border-[#0D6E6E] focus:outline-none dark:border-[#213840] dark:bg-[#132329] dark:text-[#F1F5F9] dark:focus:border-[#2DD4BF]"
              />
            </div>

            {/* Word Preview List */}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold text-[#52636A] dark:text-[#9BB0B8]">
                <span>{t('ލިސްޓުގައި ހިމެނޭ ބަސްތައް', 'Included Words', lang)}</span>
                <span
                  dir="ltr"
                  className="rounded-full bg-[#F2ECE1] px-2 py-0.5 font-mono text-[11px] text-[#142126] dark:bg-[#182C33] dark:text-[#F1F5F9]"
                >
                  {loading ? payload.entryIds.length : entries.length}
                </span>
              </div>

              {loading ? (
                <div className="space-y-2 animate-pulse">
                  {[0, 1, 2].map((idx) => (
                    <div
                      key={idx}
                      className="h-14 rounded-xl bg-[#E4DCCE]/60 dark:bg-[#182C33]"
                    />
                  ))}
                </div>
              ) : entries.length === 0 ? (
                <div className="rounded-xl border border-rose-300/60 bg-rose-50 p-4 text-center text-xs text-rose-800 dark:border-rose-500/35 dark:bg-rose-950/35 dark:text-rose-200">
                  {t(
                    'މި ލިންކުގައިވާ އެއްވެސް ބަހެއް ރަދީފުން ނުފެނުނު.',
                    'No matching words from this link were found in the dictionary.',
                    lang
                  )}
                </div>
              ) : (
                <div className="koshaaru-strip-scroll max-h-56 space-y-1.5 overflow-y-auto rounded-2xl border border-[#E4DCCE] bg-white p-2.5 dark:border-[#213840] dark:bg-[#132329]">
                  {entries.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-[#E4DCCE]/70 bg-[#FAF7F2] px-3 py-2 dark:border-[#213840] dark:bg-[#182C33]"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                        <span
                          dir="rtl"
                          className="font-display-thaana text-base font-bold text-[#142126] dark:text-[#F1F5F9]"
                        >
                          {entry.headword}
                        </span>
                        {showRomanization && entry.romanized && (
                          <span
                            dir="ltr"
                            className="font-mono text-[11px] text-[#52636A] dark:text-[#9BB0B8]"
                          >
                            /{entry.romanized}/
                          </span>
                        )}
                      </div>
                      {showEnglish && entry.enGloss && (
                        <div
                          dir="ltr"
                          className="mt-0.5 text-left text-[11px] font-semibold text-[#0D6E6E] dark:text-[#2DD4BF]"
                        >
                          {entry.enGloss}
                        </div>
                      )}
                      {entry.senses[0] && (
                        <p
                          dir="rtl"
                          className="mt-0.5 line-clamp-1 text-right text-xs leading-[2] text-[#52636A] dark:text-[#9BB0B8]"
                        >
                          {entry.senses[0]}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {!loading && missingCount > 0 && entries.length > 0 && (
                <p className="mt-1.5 text-[11px] text-[#52636A] dark:text-[#9BB0B8]">
                  {t(
                    `${missingCount} ބަހެއް ނުފެނުނު؛ ފެނުނު ${entries.length} ބަސް އިމްޕޯޓްކުރެވޭނެ.`,
                    `${missingCount} unknown word ID(s) skipped; ${entries.length} valid words ready to import.`,
                    lang
                  )}
                </p>
              )}
            </div>

            {/* Also add to FSRS checkbox */}
            <label className="flex cursor-pointer touch-manipulation items-center justify-between gap-3 rounded-2xl border border-[#E4DCCE] bg-white p-3.5 transition hover:border-[#0D6E6E]/50 hover:bg-[#F2ECE1]/60 dark:border-[#213840] dark:bg-[#132329] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]">
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-semibold text-[#142126] dark:text-[#F1F5F9]">
                  {t('FSRS މުރާޖަޢާ ލިސްޓަށްވެސް ލާ', 'Also add words to FSRS queue', lang)}
                </div>
                <div className="text-[11px] text-[#52636A] dark:text-[#9BB0B8]">
                  {t(
                    'އިމްޕޯޓްކުރާ ހުރިހާ ބަހެއް މުރާޖަޢާ ތާވަލަށް އިތުރުކުރޭ',
                    'Schedule all imported words for spaced-repetition review right away',
                    lang
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                checked={addToFsrs}
                onChange={(e) => setAddToFsrs(e.target.checked)}
                className="h-4 w-4 shrink-0 cursor-pointer accent-[#0D6E6E]"
              />
            </label>
          </div>

          {/* Footer */}
          <div
            dir={textDir}
            className="flex items-center justify-end gap-2 border-t border-[#E4DCCE] bg-white/90 px-5 py-3.5 dark:border-[#213840] dark:bg-[#132329]"
          >
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer touch-manipulation rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-4 py-2 text-xs font-semibold text-[#52636A] transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
            >
              {t('ކެންސަލް', 'Cancel', lang)}
            </button>
            <button
              type="submit"
              disabled={!canImport}
              className="inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#095555] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>{t('ލިސްޓު އިމްޕޯޓްކުރޭ', 'Import Deck', lang)}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddToDeckPicker({
  open,
  entry,
  collections,
  lang,
  showRomanization,
  showEnglish,
  onClose,
  onToggleWord,
  onCreateAndAdd,
}: AddToDeckPickerProps): ReactElement | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [newDeckName, setNewDeckName] = useState('');

  useOverlayDialog(open && Boolean(entry), onClose, dialogRef);

  useEffect(() => {
    if (open) {
      setNewDeckName('');
    }
  }, [open, entry?.id]);

  if (!open || !entry) return null;

  const textDir = getUiDirection(lang);

  const handleQuickCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newDeckName.trim();
    if (!trimmed) return;
    void triggerHaptic('success');
    onCreateAndAdd(trimmed, entry.id);
    setNewDeckName('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-to-deck-title"
      className="safe-modal-frame fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 px-0 sm:px-4 backdrop-blur-[2px]"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        tabIndex={-1}
        dir="ltr"
        className="relative z-10 flex max-h-[85dvh] w-full sm:max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-[#E4DCCE] bg-[#FAF7F2] shadow-2xl focus:outline-none dark:border-[#213840] dark:bg-[#0B161A]"
      >
        {/* Header */}
        <div
          dir={textDir}
          className="flex items-center justify-between gap-2 border-b border-[#E4DCCE] bg-white/90 px-5 py-3.5 dark:border-[#213840] dark:bg-[#132329]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Layers className="h-4 w-4 shrink-0 text-[#0D6E6E] dark:text-[#2DD4BF]" />
            <h2
              id="add-to-deck-title"
              className="font-display-thaana truncate text-base font-bold text-[#142126] dark:text-[#F1F5F9]"
            >
              {t('ބަސް ލިސްޓަށް ލާ', 'Add to Study Deck', lang)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('ބަންދުކުރޭ', 'Close', lang)}
            className="cursor-pointer touch-manipulation rounded-xl p-1.5 text-[#52636A] transition hover:bg-[#F2ECE1] hover:text-[#142126] dark:text-[#9BB0B8] dark:hover:bg-[#1E3640] dark:hover:text-[#F1F5F9]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Target Word Preview */}
        <div className="border-b border-[#E4DCCE]/70 bg-[#F2ECE1]/70 px-5 py-3 dark:border-[#213840] dark:bg-[#132329]/70">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span
              dir="rtl"
              className="font-display-thaana text-xl font-bold text-[#142126] dark:text-[#F1F5F9]"
            >
              {entry.headword}
            </span>
            {showRomanization && entry.romanized && (
              <span
                dir="ltr"
                className="font-mono text-xs text-[#52636A] dark:text-[#9BB0B8]"
              >
                /{entry.romanized}/
              </span>
            )}
          </div>
          {showEnglish && entry.enGloss && (
            <div
              dir="ltr"
              className="mt-0.5 truncate text-left text-xs font-semibold text-[#0D6E6E] dark:text-[#2DD4BF]"
            >
              {entry.enGloss}
            </div>
          )}
        </div>

        {/* Deck Toggles */}
        <div dir={textDir} className="flex-1 space-y-2 overflow-y-auto p-4 sm:p-5">
          {collections.length === 0 ? (
            <p className="rounded-2xl border border-[#E4DCCE] bg-white p-4 text-center text-xs text-[#52636A] dark:border-[#213840] dark:bg-[#132329] dark:text-[#9BB0B8]">
              {t(
                'އަދި ލިސްޓެއް ނެތް. ތިރިން އައު ލިސްޓެއް ހަދައި މި ބަސް އިތުރުކުރައްވާ.',
                'No custom decks yet. Create your first deck below to add this word.',
                lang
              )}
            </p>
          ) : (
            collections.map((col) => {
              const included = col.entryIds.includes(entry.id);
              const isFull = !included && col.entryIds.length >= MAX_COLLECTION_WORDS;

              return (
                <button
                  key={col.id}
                  type="button"
                  disabled={isFull}
                  aria-pressed={included}
                  onClick={() => {
                    void triggerHaptic('light');
                    onToggleWord(col.id, entry.id);
                  }}
                  className={`flex w-full cursor-pointer touch-manipulation items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-start transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    included
                      ? 'border-[#0D6E6E] bg-[#0D6E6E]/10 hover:bg-[#0D6E6E]/15 dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:hover:bg-[#2DD4BF]/25'
                      : 'border-[#E4DCCE] bg-white hover:border-[#0D6E6E]/50 hover:bg-[#F2ECE1]/60 dark:border-[#213840] dark:bg-[#132329] dark:hover:border-[#2DD4BF]/50 dark:hover:bg-[#1E3640]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[#142126] dark:text-[#F1F5F9]">
                      {col.name}
                    </div>
                    <div className="text-[11px] text-[#52636A] dark:text-[#9BB0B8]">
                      <span dir="ltr" className="font-mono">
                        {col.entryIds.length}/{MAX_COLLECTION_WORDS}
                      </span>{' '}
                      {isFull
                        ? t('· ލިސްޓު ފުރިއްޖެ', '· Deck full', lang)
                        : t('ބަސް', 'words', lang)}
                    </div>
                  </div>

                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition ${
                      included
                        ? 'border-[#0D6E6E] bg-[#0D6E6E] text-white dark:border-[#2DD4BF] dark:bg-[#2DD4BF] dark:text-[#0B161A]'
                        : 'border-[#E4DCCE] bg-[#FAF7F2] text-transparent dark:border-[#213840] dark:bg-[#182C33]'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Create New Deck & Add Form */}
        <form
          onSubmit={handleQuickCreate}
          dir={textDir}
          className="safe-bottom-bar border-t border-[#E4DCCE] bg-white/95 px-4 pt-3 sm:px-5 dark:border-[#213840] dark:bg-[#132329]"
        >
          <label
            htmlFor="quick-new-deck-name"
            className="mb-1.5 block text-xs font-semibold text-[#52636A] dark:text-[#9BB0B8]"
          >
            {t('އައު ލިސްޓެއް ހަދާފައި މި ބަސް ލާ', 'Create a new deck & add word', lang)}
          </label>
          <div className="flex items-center gap-2">
            <input
              id="quick-new-deck-name"
              type="text"
              value={newDeckName}
              maxLength={MAX_COLLECTION_NAME_LEN}
              onChange={(e) => setNewDeckName(e.target.value)}
              placeholder={t('އައު ލިސްޓުގެ ނަން...', 'New deck name...', lang)}
              className="min-w-0 flex-1 rounded-xl border border-[#E4DCCE] bg-[#FAF7F2] px-3 py-2 text-xs sm:text-sm text-[#142126] placeholder:text-[#52636A]/70 focus:border-[#0D6E6E] focus:outline-none dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:placeholder:text-[#9BB0B8]/70 dark:focus:border-[#2DD4BF]"
            />
            <button
              type="submit"
              disabled={!newDeckName.trim()}
              className="inline-flex shrink-0 cursor-pointer touch-manipulation items-center gap-1 rounded-xl bg-[#0D6E6E] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#095555] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{t('ހަދާފައި ލާ', 'Create & Add', lang)}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
