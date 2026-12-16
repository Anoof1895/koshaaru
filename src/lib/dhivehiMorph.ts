import type { DictionaryEntry } from '../types/dictionary.ts';
import {
  hasThaana,
  stripThaanaPunctuation,
  THAANA_BASE_CONSONANTS,
  THAANA_FILI,
} from './thaana.ts';

export type MorphMatchKind = 'exact' | 'stem' | 'prefix' | 'none';

export interface ResolvedToken {
  raw: string;
  clean: string;
  isThaana: boolean;
  isWhitespace: boolean;
  matchKind: MorphMatchKind;
  matchedHeadword: string | null;
  entryId: number | null;
  strippedSuffix: string | null;
}

export interface PassageAnalysisResult {
  tokens: ResolvedToken[];
  entriesById: Record<number, DictionaryEntry>;
  totalThaanaWords: number;
  matchedWordCount: number;
  uniqueEntryIds: number[];
}

export const SAMPLE_PASSAGES: Array<{
  id: string;
  titleEn: string;
  titleDv: string;
  text: string;
}> = [
  {
    id: 'maritime-heritage',
    titleEn: 'Maritime Heritage',
    titleDv: 'ކަނޑުމަތީގެ ތަރިކަ',
    text: 'ދިވެހިރާއްޖޭގެ ރަށްތަކާއި ފަޅުތަކުގައި މަސްވެރިކަމަކީ އިހު ޒަމާނުއްސުރެ ކުރަމުން އައި މުހިންމު މަސައްކަތެކެވެ. ދޯނިފަހަރުގައި ކަނޑަށް ނުކުމެ، މާކަނޑުން ކަނޑުމަސް ބާނައިގެން ރަށަށް ގެނެސް ކައްކައި ހިއްކުމަކީ ދިވެހީންގެ ދިރިއުޅުމާ ގުޅިފައިވާ ކަމެކެވެ.',
  },
  {
    id: 'maldivian-wisdom',
    titleEn: 'Maldivian Wisdom',
    titleDv: 'ދިވެހި ހަރުބަހާއި ޙިކުމަތް',
    text: 'ކެތްތެރިކަމަކީ މާތް ސިފައެކެވެ. އެކުވެރިކަމާއި ލޯބިން ދިރިއުޅޭ މުޖުތަމަޢެއްގައި އަމާންކަމާއި އުފާވެރިކަން އަބަދުވެސް ދެމިހުރެއެވެ. އިހުގެ ދިވެހީންގެ ބަސްމަގާއި ހަރުބަސްތަކުން ޢިލްމާއި ހިކުމަތް ދަސްވެއެވެ.',
  },
  {
    id: 'island-nature',
    titleEn: 'Island Life & Nature',
    titleDv: 'ރަށު ދިރިއުޅުމާއި ޤުދުރަތް',
    text: 'ހެނދުނުގެ ފިނި ވައިރޯޅިއާއެކު ދޮންވެލި ތުނޑީގައި ރާޅު ޖަހާ އަޑު އިވެއެވެ. ރުއްގަހުގެ ހިޔާވަހިކަމުގައި ދޫނިސޫފާސޫފި އުދުހެމުން ދާއިރު، ފަޅުގެ ސާފު ފެނުގައި ކުދި މަސްތައް ފަތަމުން ދެއެވެ.',
  },
];

const CONSONANT_SET = new Set<string>(THAANA_BASE_CONSONANTS);
const FILI_SET = new Set<string>(THAANA_FILI);

const LONG_TO_SHORT_FILI: Record<string, string> = {
  'ޭ': 'ެ',
  'ާ': 'ަ',
  'ީ': 'ި',
  'ޫ': 'ު',
  'ޯ': 'ޮ',
};

const DOTTED_TO_PLAIN_CONSONANT: Record<string, string> = {
  'ޙ': 'ހ',
  'ޢ': 'އ',
  'ޞ': 'ސ',
  'ޠ': 'ތ',
  'ޘ': 'ތ',
  'ޛ': 'ދ',
  'ޟ': 'ދ',
  'ޡ': 'ޒ',
  'ޜ': 'ޒ',
  'ޚ': 'ކ',
  'ޤ': 'ގ',
  'ޣ': 'ގ',
};

/**
 * High-frequency irregular Dhivehi verbal participles and inflected forms
 * whose surface stems differ from the Radheef masdhar (infinitive) headword.
 */
const IRREGULAR_LEMMAS: Record<string, string> = {
  'އައި': 'އައުން',
  'އައިސް': 'އައުން',
  'އާދޭ': 'އައުން',
  'އަންނަ': 'އައުން',
  'ގެނެސް': 'ގެނައުން',
  'ގެންނަ': 'ގެނައުން',
  'ނުކުމެ': 'ނުކުތުން',
  'ނުކުންނަ': 'ނުކުތުން',
  'ދިޔަ': 'ދިއުން',
  'ގޮސް': 'ދިއުން',
  'ދާ': 'ދިއުން',
  'ދެ': 'ދިއުން',
  'ދެއެވެ': 'ދިއުން',
  'ދާއިރު': 'ދިއުން',
  'ކޮށް': 'ކުރުން',
  'ކުރާ': 'ކުރުން',
  'ކުރި': 'ކުރުން',
  'ކުރެ': 'ކުރުން',
  'ކުރެވޭ': 'ކުރުން',
  'ވެ': 'ވުން',
  'ވާ': 'ވުން',
  'ވީ': 'ވުން',
  'ވެއެވެ': 'ވުން',
  'ހުރި': 'ހުރުން',
  'ހުރެ': 'ހުރުން',
  'ހުންނަ': 'ހުރުން',
  'އޮތް': 'އޮތުން',
  'އޮވެ': 'އޮތުން',
  'އޮންނަ': 'އޮތުން',
  'އިނދެ': 'އިނުން',
  'އިންނަ': 'އިނުން',
  'ދީ': 'ދިނުން',
  'ދޭ': 'ދިނުން',
  'ދިން': 'ދިނުން',
  'ބުނެ': 'ބުނުން',
  'ބުނާ': 'ބުނުން',
  'ބުނި': 'ބުނުން',
  'ފެނި': 'ފެނުން',
  'ފެންނަ': 'ފެނުން',
  'ލިބި': 'ލިބުން',
  'ލިބޭ': 'ލިބުން',
  'ލިބުނު': 'ލިބުން',
  'ކައި': 'ކެއުން',
  'ބޮއި': 'ބުއިން',
  'ލައި': 'ލުން',
  'ދަސްވެ': 'ދަސްވުން',
  'ދަސްވެއެވެ': 'ދަސްވުން',
  'ދެމިހުރެ': 'ދެމިހުރުން',
  'ދެމިހުރެއެވެ': 'ދެމިހުރުން',
  'އަބަދުވެސް': 'އަބަދު',
};

/**
 * Maldivian Dhivehi nominal, plural, case, copula, and verbal suffixes
 * ordered longest-first so compound suffixes peel before atomic ones.
 * Note: `ަކީ` precedes `މަކީ` only via morphophonemic preference so
 * `މަސްވެރިކަމަކީ` restores via `-މ -> -ން` (`strippedSuffix = 'ަކީ'`).
 */
const SUFFIXES: readonly string[] = [
  'ތަކުގައެވެ',
  'ފަހަރުގައި',
  'ތަކެއްގައި',
  'ތަކަކަށް',
  'ތަކަކުން',
  'ތަކަކާއި',
  'ތަކުގައި',
  'ތަކެއްގެ',
  'ތަކަކީ',
  'ފަހަރުގެ',
  'ފަހަރަށް',
  'ފަހަރުން',
  'ފަހަރާއި',
  'ައިފައިވާ',
  'ެފައިވާ',
  'ިފައިވާ',
  'ުއްސުރެ',
  'ތަކާއި',
  'ތަކުގެ',
  'ތަކަށް',
  'ތަކުން',
  'ތަކެއް',
  'ތަކުގަ',
  'ފަހަރު',
  'އެއްގައި',
  'ެއްގައި',
  'އެކެވެ',
  'ފައިވާ',
  'ައިގެން',
  'ެގެން',
  'ިގެން',
  'ައިފައި',
  'ެފައި',
  'ިފައި',
  'އާއެކު',
  'ާއެކު',
  'އެއްގެ',
  'ެއްގެ',
  'އަކަށް',
  'ަކަށް',
  'އަކުން',
  'ަކުން',
  'އަކާއި',
  'ަކާއި',
  'ގައެވެ',
  'ެކެވެ',
  'އެއެވެ',
  'ެއެވެ',
  'ިއްޔާ',
  'އަކީ',
  'ަކީ',
  'މަކީ',
  'އެވެ',
  'ެވެ',
  'އާއި',
  'ާއި',
  'ފައި',
  'ަމުން',
  'ެމުން',
  'ިމުން',
  'މުން',
  'ގެން',
  'ތައް',
  'އެއް',
  'ެއް',
  'ގައި',
  'އަށް',
  'ަށް',
  'އިން',
  'ުން',
  'އަސް',
  'ަސް',
  'ވެސް',
  'އައި',
  'ައި',
  'ގެ',
  'ގަ',
  'އާ',
  'އެ',
  'ން',
  'ާ',
  'ޭ',
  'ެ',
  'ި',
  'ީ',
];

function cleanExtraPunctuation(token: string): string {
  const base = stripThaanaPunctuation(token);
  return base.replace(/^[“”‘’–—…؛،.؟!]+|[“”‘’–—…؛،.؟!]+$/g, '');
}

function isValidHeadwordCandidate(candidate: string): boolean {
  // Never resolve to a single bare Thaana alphabet letter
  return candidate.length >= 2;
}

function normalizeDottedConsonants(word: string): string {
  let out = '';
  let changed = false;
  for (const ch of word) {
    const mapped = DOTTED_TO_PLAIN_CONSONANT[ch];
    if (mapped) {
      out += mapped;
      changed = true;
    } else {
      out += ch;
    }
  }
  return changed ? out : word;
}

function lookupHeadword(
  candidate: string,
  headwordToId: Map<string, number>
): { headword: string; entryId: number } | null {
  if (!isValidHeadwordCandidate(candidate)) return null;
  const direct = headwordToId.get(candidate);
  if (direct !== undefined) {
    return { headword: candidate, entryId: direct };
  }
  const normalized = normalizeDottedConsonants(candidate);
  if (normalized !== candidate) {
    const normId = headwordToId.get(normalized);
    if (normId !== undefined) {
      return { headword: normalized, entryId: normId };
    }
  }
  return null;
}

/**
 * Applies Dhivehi front-vowel verbal umlaut on the first syllable of a stem:
 * e.g. `ކައްކ` -> `ކެއްކ` (for `ކެއްކުން`), `ބާނ` -> `ބޭނ` (for `ބޭނުން`),
 * `ޖަހ` -> `ޖެހ` (for `ޖެހުން`), `ފަތ` -> `ފެތ` (for `ފެތުން`).
 */
function applyFirstSyllableUmlaut(stem: string): string | null {
  if (stem.length < 2) return null;
  const second = stem[1];
  if (second === 'ަ') {
    return stem[0] + 'ެ' + stem.slice(2);
  }
  if (second === 'ާ') {
    return stem[0] + 'ޭ' + stem.slice(2);
  }
  return null;
}

const VERBAL_SUFFIX_SET = new Set<string>([
  'ައިފައިވާ',
  'ެފައިވާ',
  'ިފައިވާ',
  'ފައިވާ',
  'ައިގެން',
  'ެގެން',
  'ިގެން',
  'ައިފައި',
  'ެފައި',
  'ިފައި',
  'ފައި',
  'ަމުން',
  'ެމުން',
  'ިމުން',
  'މުން',
  'ގެން',
  'އައި',
  'ައި',
]);

function restoreVerbalStem(
  stem: string,
  headwordToId: Map<string, number>
): { headword: string; entryId: number } | null {
  if (stem.length < 2) return null;

  // Irregular verbal participle on stem (e.g. `ނުކުމެގެން` -> `ނުކުމެ` -> `ނުކުތުން`)
  const irregular = IRREGULAR_LEMMAS[stem];
  if (irregular) {
    const found = lookupHeadword(irregular, headwordToId);
    if (found) return found;
  }

  const lastChar = stem[stem.length - 1];

  if (CONSONANT_SET.has(lastChar)) {
    for (const ending of ['ުން', 'ން', 'އުން', 'އިން']) {
      const found = lookupHeadword(stem + ending, headwordToId);
      if (found) return found;
    }

    const umlaut = applyFirstSyllableUmlaut(stem);
    if (umlaut) {
      for (const ending of ['ުން', 'ން']) {
        const found = lookupHeadword(umlaut + ending, headwordToId);
        if (found) return found;
      }
    }
  }

  if (FILI_SET.has(lastChar)) {
    const plusN = lookupHeadword(stem + 'ން', headwordToId);
    if (plusN) return plusN;

    const bare = stem.slice(0, -1);
    if (bare.length >= 2) {
      for (const ending of ['ުން', 'ން', 'އުން', 'އިން']) {
        const found = lookupHeadword(bare + ending, headwordToId);
        if (found) return found;
      }

      const umlautBare = applyFirstSyllableUmlaut(bare);
      if (umlautBare) {
        for (const ending of ['ުން', 'ން']) {
          const found = lookupHeadword(umlautBare + ending, headwordToId);
          if (found) return found;
        }
      }
    }
  }

  return null;
}

/**
 * Attempts to restore a peeled stem to its canonical Radheef dictionary headword
 * using Dhivehi morphophonemic rules.
 */
function restoreStemToHeadword(
  stem: string,
  headwordToId: Map<string, number>,
  preferVerbal = false
): { headword: string; entryId: number } | null {
  if (stem.length < 2) return null;

  if (preferVerbal) {
    const verbal = restoreVerbalStem(stem, headwordToId);
    if (verbal) return verbal;
  }

  // 1. Direct stem match
  const direct = lookupHeadword(stem, headwordToId);
  if (direct) return direct;

  // 2. Irregular lemma lookup on peeled stem (e.g. `ނުކުމެގެން` -> `ނުކުމެ` -> `ނުކުތުން`)
  const irregular = IRREGULAR_LEMMAS[stem];
  if (irregular) {
    const found = lookupHeadword(irregular, headwordToId);
    if (found) return found;
  }

  const lastChar = stem[stem.length - 1];

  // 3. `-މ` -> `-ން` nasal alternation (މަސްވެރިކަމ -> މަސްވެރިކަން, ކަމ -> ކަން)
  if (lastChar === 'މ') {
    const nasal = lookupHeadword(stem.slice(0, -1) + 'ން', headwordToId);
    if (nasal) return nasal;
  }
  if (stem.endsWith('މު') && stem.length >= 3) {
    const nasal = lookupHeadword(stem.slice(0, -2) + 'ން', headwordToId);
    if (nasal) return nasal;
  }

  // 3b. `-ހ` / `-ހު` -> `-ސް` Dhivehi lenition restoration (ދުވަހުގެ -> ދުވަސް, ރުއްގަހުގެ -> ރުއްގަސް, ބަހަށް -> ބަސް)
  if (lastChar === 'ހ') {
    const sibilant = lookupHeadword(stem.slice(0, -1) + 'ސް', headwordToId);
    if (sibilant) return sibilant;
  }
  if (stem.endsWith('ހު') && stem.length >= 3) {
    const sibilant = lookupHeadword(stem.slice(0, -2) + 'ސް', headwordToId);
    if (sibilant) return sibilant;
  }

  // 4. Final long vowel shortening (ޭ->ެ, ާ->ަ, ީ->ި, ޫ->ު, ޯ->ޮ)
  const shortenedFili = LONG_TO_SHORT_FILI[lastChar];
  if (shortenedFili) {
    const shortened = stem.slice(0, -1) + shortenedFili;
    const found = lookupHeadword(shortened, headwordToId);
    if (found) return found;
  }

  // 5. Epenthetic `-ު` -> `-ް` before case/plural suffixes (ރަށު -> ރަށް, ފޮތު -> ފޮތް)
  if (lastChar === 'ު') {
    const sukunStem = stem.slice(0, -1) + 'ް';
    const found = lookupHeadword(sukunStem, headwordToId);
    if (found) return found;
  }

  // 6. Bare consonant stem restoration: `+ް`, `+ު`, `+ަ`, `+ި`, `+ެ`, `+ޮ`
  if (CONSONANT_SET.has(lastChar)) {
    for (const fili of ['ް', 'ު', 'ަ', 'ި', 'ެ', 'ޮ']) {
      const found = lookupHeadword(stem + fili, headwordToId);
      if (found) return found;
    }
  }

  // 7. Verbal participle / infinitive restoration fallback
  if (!preferVerbal) {
    const verbal = restoreVerbalStem(stem, headwordToId);
    if (verbal) return verbal;
  }

  return null;
}

export function resolveThaanaToken(
  cleanToken: string,
  headwordToId: Map<string, number>
): {
  matchKind: MorphMatchKind;
  matchedHeadword: string | null;
  entryId: number | null;
  strippedSuffix: string | null;
} {
  if (!cleanToken || !hasThaana(cleanToken)) {
    return {
      matchKind: 'none',
      matchedHeadword: null,
      entryId: null,
      strippedSuffix: null,
    };
  }

  // Stage 1: Exact headword match
  const exactId = headwordToId.get(cleanToken);
  if (exactId !== undefined) {
    return {
      matchKind: 'exact',
      matchedHeadword: cleanToken,
      entryId: exactId,
      strippedSuffix: null,
    };
  }

  // Stage 1b: Dotted-to-plain Thaana consonant exact match (e.g. `ޙިކުމަތް` -> `ހިކުމަތް`)
  const normalizedExact = normalizeDottedConsonants(cleanToken);
  if (normalizedExact !== cleanToken) {
    const normExactId = headwordToId.get(normalizedExact);
    if (normExactId !== undefined) {
      return {
        matchKind: 'stem',
        matchedHeadword: normalizedExact,
        entryId: normExactId,
        strippedSuffix: null,
      };
    }
  }

  // Stage 1c: High-frequency irregular Dhivehi verbal participles / inflected forms
  const irregularFull = IRREGULAR_LEMMAS[cleanToken];
  if (irregularFull) {
    const found = lookupHeadword(irregularFull, headwordToId);
    if (found) {
      return {
        matchKind: 'stem',
        matchedHeadword: found.headword,
        entryId: found.entryId,
        strippedSuffix: null,
      };
    }
  }

  // Stage 2: 1-pass longest-first suffix peeling + Stage 3 morphophonemic restoration
  const pass1Stems: Array<{ stem: string; suffix: string }> = [];
  for (const suffix of SUFFIXES) {
    if (
      cleanToken.length > suffix.length + 1 &&
      cleanToken.endsWith(suffix)
    ) {
      const stem = cleanToken.slice(0, cleanToken.length - suffix.length);
      const restored = restoreStemToHeadword(
        stem,
        headwordToId,
        VERBAL_SUFFIX_SET.has(suffix)
      );
      if (restored) {
        return {
          matchKind: 'stem',
          matchedHeadword: restored.headword,
          entryId: restored.entryId,
          strippedSuffix: suffix,
        };
      }
      if (stem.length >= 4) {
        pass1Stems.push({ stem, suffix });
      }
    }
  }

  // Stage 2b: 2-pass chained suffix peeling where safe
  for (const { stem: stem1, suffix: suffix1 } of pass1Stems) {
    for (const suffix2 of SUFFIXES) {
      if (
        stem1.length > suffix2.length + 1 &&
        stem1.endsWith(suffix2)
      ) {
        const stem2 = stem1.slice(0, stem1.length - suffix2.length);
        if (stem2.length < 2) continue;
        const restored = restoreStemToHeadword(
          stem2,
          headwordToId,
          VERBAL_SUFFIX_SET.has(suffix2) || VERBAL_SUFFIX_SET.has(suffix1)
        );
        if (restored) {
          return {
            matchKind: 'stem',
            matchedHeadword: restored.headword,
            entryId: restored.entryId,
            strippedSuffix: suffix2 + suffix1,
          };
        }
      }
    }
  }

  // Stage 3c: Direct verbal stem restoration on unpeeled token (e.g. `ޖަހާ` -> `ޖެހުން`)
  const directRestored = restoreStemToHeadword(cleanToken, headwordToId);
  if (directRestored) {
    return {
      matchKind: 'stem',
      matchedHeadword: directRestored.headword,
      entryId: directRestored.entryId,
      strippedSuffix: null,
    };
  }

  // Stage 4: Safe longest-prefix headword fallback (min 3 chars and >= 60% of token length)
  const minPrefixLen = Math.max(3, Math.ceil(cleanToken.length * 0.6));
  for (let len = cleanToken.length - 1; len >= minPrefixLen; len--) {
    const prefix = cleanToken.slice(0, len);
    const found = lookupHeadword(prefix, headwordToId);
    if (found) {
      const remainder = cleanToken.slice(len);
      return {
        matchKind: 'prefix',
        matchedHeadword: found.headword,
        entryId: found.entryId,
        strippedSuffix: remainder || null,
      };
    }
  }

  return {
    matchKind: 'none',
    matchedHeadword: null,
    entryId: null,
    strippedSuffix: null,
  };
}

export function analyzeDhivehiPassage(
  text: string,
  headwordToId: Map<string, number>,
  entries: DictionaryEntry[]
): PassageAnalysisResult {
  const parts = text ? text.split(/(\s+)/) : [];
  const tokens: ResolvedToken[] = [];
  const entriesById: Record<number, DictionaryEntry> = {};
  const uniqueEntryIds: number[] = [];
  const seenIds = new Set<number>();
  let idLookupMap: Map<number, DictionaryEntry> | null = null;

  const findEntryById = (id: number): DictionaryEntry | undefined => {
    const direct = entries[id];
    if (direct && direct.id === id) return direct;
    if (!idLookupMap) {
      idLookupMap = new Map<number, DictionaryEntry>();
      for (let i = 0; i < entries.length; i++) {
        idLookupMap.set(entries[i].id, entries[i]);
      }
    }
    return idLookupMap.get(id);
  };

  let totalThaanaWords = 0;
  let matchedWordCount = 0;

  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i];
    if (!raw) continue;

    const isWhitespace = /^\s+$/.test(raw);
    if (isWhitespace) {
      tokens.push({
        raw,
        clean: '',
        isThaana: false,
        isWhitespace: true,
        matchKind: 'none',
        matchedHeadword: null,
        entryId: null,
        strippedSuffix: null,
      });
      continue;
    }

    const clean = cleanExtraPunctuation(raw);
    const isThaana = clean.length > 0 && hasThaana(clean);

    if (!isThaana) {
      tokens.push({
        raw,
        clean,
        isThaana: false,
        isWhitespace: false,
        matchKind: 'none',
        matchedHeadword: null,
        entryId: null,
        strippedSuffix: null,
      });
      continue;
    }

    totalThaanaWords += 1;
    const resolved = resolveThaanaToken(clean, headwordToId);

    if (resolved.entryId !== null) {
      const entry = findEntryById(resolved.entryId);
      if (entry) {
        matchedWordCount += 1;
        if (!seenIds.has(entry.id)) {
          seenIds.add(entry.id);
          uniqueEntryIds.push(entry.id);
          entriesById[entry.id] = entry;
        }
        tokens.push({
          raw,
          clean,
          isThaana: true,
          isWhitespace: false,
          matchKind: resolved.matchKind,
          matchedHeadword: resolved.matchedHeadword,
          entryId: entry.id,
          strippedSuffix: resolved.strippedSuffix,
        });
        continue;
      }
    }

    tokens.push({
      raw,
      clean,
      isThaana: true,
      isWhitespace: false,
      matchKind: 'none',
      matchedHeadword: null,
      entryId: null,
      strippedSuffix: null,
    });
  }

  return {
    tokens,
    entriesById,
    totalThaanaWords,
    matchedWordCount,
    uniqueEntryIds,
  };
}
