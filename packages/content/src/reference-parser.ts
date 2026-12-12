/**
 * Reads a typed Scripture reference such as "Rom 8:28", "John 3",
 * "Genesis 1:1-5" or "Genesis 1-3". Books and limits come from the one Bible
 * catalogue (bible.ts); only extra spellings are listed here.
 *
 * Supported: a chapter, a chapter range, a verse, or a verse range inside one
 * chapter. Ranges that cross chapters with verses ("8:28-9:2") are not. For a
 * one-chapter book, "Jude 5" means verse 5 ("Jude 1" means the chapter).
 */
import { BIBLE_BOOKS, getBook } from "./bible.js";
import { MAX_VERSE, type ScriptureReference } from "./scripture.js";

export interface ScriptureQuery {
  book: string;
  chapterStart: number;
  chapterEnd: number;
  /** Null: whole chapters. Otherwise chapterStart equals chapterEnd. */
  verseStart: number | null;
  verseEnd: number | null;
}

/** Spellings besides the full name, without spaces or punctuation. */
const ALIASES: Record<string, string> = {
  GEN: "gen ge gn",
  EXO: "exo ex exod",
  LEV: "lev le lv",
  NUM: "num nu nm nb",
  DEU: "deu deut dt",
  JOS: "jos josh",
  JDG: "jdg judg jg",
  RUT: "rut ru rth",
  "1SA": "1sa 1sam 1sm",
  "2SA": "2sa 2sam 2sm",
  "1KI": "1ki 1kgs 1kin",
  "2KI": "2ki 2kgs 2kin",
  "1CH": "1ch 1chr 1chron",
  "2CH": "2ch 2chr 2chron",
  EZR: "ezr",
  NEH: "neh ne",
  EST: "est esth",
  JOB: "jb",
  PSA: "psa ps psalm pss psm",
  PRO: "pro prov pr prv",
  ECC: "ecc eccl eccles qoh",
  SNG: "sng song sos songofsongs canticles",
  ISA: "isa is",
  JER: "jer je",
  LAM: "lam la",
  EZK: "ezk ezek eze",
  DAN: "dan da dn",
  HOS: "hos ho",
  JOL: "jol jl",
  AMO: "amo am",
  OBA: "oba obad ob",
  JON: "jon jnh",
  MIC: "mic mi",
  NAM: "nam nah na",
  HAB: "hab",
  ZEP: "zep zeph",
  HAG: "hag hg",
  ZEC: "zec zech",
  MAL: "mal",
  MAT: "mat matt mt",
  MRK: "mrk mk mar",
  LUK: "luk lk lu",
  JHN: "jhn jn joh",
  ACT: "act ac",
  ROM: "rom ro rm",
  "1CO": "1co 1cor",
  "2CO": "2co 2cor",
  GAL: "gal ga",
  EPH: "eph",
  PHP: "php phil pp",
  COL: "col",
  "1TH": "1th 1thess 1thes",
  "2TH": "2th 2thess 2thes",
  "1TI": "1ti 1tim",
  "2TI": "2ti 2tim",
  TIT: "tit",
  PHM: "phm philem",
  HEB: "heb",
  JAS: "jas jm",
  "1PE": "1pe 1pet 1pt",
  "2PE": "2pe 2pet 2pt",
  "1JN": "1jn 1jo 1joh",
  "2JN": "2jn 2jo 2joh",
  "3JN": "3jn 3jo 3joh",
  JUD: "jude jud",
  REV: "rev re revelations",
};

const BOOK_BY_NAME = new Map<string, string>();
for (const book of BIBLE_BOOKS) {
  BOOK_BY_NAME.set(book.name.toLowerCase().replace(/\s+/g, ""), book.id);
  for (const alias of (ALIASES[book.id] ?? "").split(" ")) {
    if (alias !== "") BOOK_BY_NAME.set(alias, book.id);
  }
}

const PATTERN =
  /^([123]|i{1,3} )? ?([a-z][a-z ]{0,30}?) ?(\d{1,3})(?: ?: ?(\d{1,3})(?: ?- ?(\d{1,3}))?| ?- ?(\d{1,3}))?$/;

export function parseScriptureQuery(input: unknown): ScriptureQuery | null {
  if (typeof input !== "string" || input.length > 60) return null;
  const text = input
    .toLowerCase()
    .replace(/[‐-―−]/g, "-")
    .replace(/(?<=[a-z])\./g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = PATTERN.exec(text);
  if (match === null) return null;
  const [, prefix = "", name = "", first, verse, verseTo, chapterTo] = match;
  const trimmed = prefix.trim();
  const number = trimmed.startsWith("i") ? String(trimmed.length) : trimmed;
  const book = getBook(BOOK_BY_NAME.get(number + name.replace(/ /g, "")) ?? "");
  if (book === undefined) return null;

  let chapterStart = Number(first);
  let chapterEnd = chapterTo === undefined ? chapterStart : Number(chapterTo);
  let verseStart = verse === undefined ? null : Number(verse);
  let verseEnd = verseTo === undefined ? verseStart : Number(verseTo);
  if (
    book.chapters === 1 &&
    verseStart === null &&
    (chapterStart > 1 || chapterTo !== undefined)
  ) {
    verseStart = chapterStart;
    verseEnd = chapterEnd;
    chapterStart = chapterEnd = 1;
  }

  if (chapterStart < 1 || chapterEnd > book.chapters) return null;
  if (chapterEnd < chapterStart) return null;
  if (verseStart !== null) {
    if (verseStart < 1 || verseEnd === null) return null;
    if (verseEnd < verseStart || verseEnd > MAX_VERSE) return null;
  }
  return { book: book.id, chapterStart, chapterEnd, verseStart, verseEnd };
}

export function formatScriptureQuery(query: ScriptureQuery): string {
  const name = getBook(query.book)?.name ?? query.book;
  const { chapterStart, chapterEnd, verseStart, verseEnd } = query;
  if (verseStart === null) {
    return chapterStart === chapterEnd
      ? `${name} ${chapterStart}`
      : `${name} ${chapterStart}–${chapterEnd}`;
  }
  return verseEnd === null || verseEnd === verseStart
    ? `${name} ${chapterStart}:${verseStart}`
    : `${name} ${chapterStart}:${verseStart}–${verseEnd}`;
}

/** The structured references a query stands for (one per chapter). */
export function referencesFromQuery(
  query: ScriptureQuery,
): ScriptureReference[] {
  const out: ScriptureReference[] = [];
  for (let c = query.chapterStart; c <= query.chapterEnd; c += 1) {
    out.push({
      book: query.book,
      chapter: c,
      verseStart: query.verseStart,
      verseEnd: query.verseEnd === query.verseStart ? null : query.verseEnd,
    });
  }
  return out;
}
