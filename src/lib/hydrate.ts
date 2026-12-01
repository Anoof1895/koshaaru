import type {
  CategoryTag,
  DialectTag,
  DictionaryEntry,
  InferredWordclass,
  RegisterTag,
} from '../types/dictionary.ts';

export interface CompactEntry {
  i: number;
  si?: number[];
  h: string;
  r: string;
  g: number;
  s: string[];
  eg?: string;
  em?: string;
  ct?: CategoryTag[];
  wc?: string[];
  iw?: InferredWordclass;
  d?: DialectTag[];
  rg?: RegisterTag[];
  sy?: number[];
  so?: number[];
  eb?: number[];
  f?: number[];
  fr?: string;
  rc?: number;
  cd?: 1;
}

const EMPTY_STRINGS = Object.freeze([]) as unknown as string[];
const EMPTY_NUMBERS = Object.freeze([]) as unknown as number[];
const EMPTY_CATEGORIES = Object.freeze([]) as unknown as CategoryTag[];
const EMPTY_DIALECTS = Object.freeze([]) as unknown as DialectTag[];
const EMPTY_REGISTERS = Object.freeze([]) as unknown as RegisterTag[];

export function hydrateEntry(c: CompactEntry): DictionaryEntry {
  return {
    id: c.i,
    headword: c.h,
    romanized: c.r,
    graphemeCount: c.g,
    wordclasses: c.wc ?? EMPTY_STRINGS,
    inferredWordclass: c.iw ?? null,
    senses: c.s,
    enGloss: c.eg,
    enMeaning: c.em,
    categories: c.ct ?? EMPTY_CATEGORIES,
    dialects: c.d ?? EMPTY_DIALECTS,
    registers: c.rg ?? EMPTY_REGISTERS,
    synonymIds: c.sy ?? EMPTY_NUMBERS,
    synonymOfIds: c.so ?? EMPTY_NUMBERS,
    explicitBaseIds: c.eb ?? EMPTY_NUMBERS,
    familyIds: c.f ?? EMPTY_NUMBERS,
    familyRoot: c.fr ?? null,
    referencedInCount: c.rc ?? 0,
    isCuratedDaily: c.cd === 1,
  };
}
