/**
 * The 66 books of the Protestant canon. Stable three-letter identifiers
 * (the USFM codes) are what the database stores; names are for display.
 * Chapter counts are used to validate references (verse counts are not
 * modelled: this is not a Bible text database).
 */
export interface BibleBook {
  readonly id: string;
  readonly name: string;
  readonly testament: "OT" | "NT";
  readonly chapters: number;
}

const ot = (id: string, name: string, chapters: number): BibleBook => ({
  id,
  name,
  testament: "OT",
  chapters,
});
const nt = (id: string, name: string, chapters: number): BibleBook => ({
  id,
  name,
  testament: "NT",
  chapters,
});

export const BIBLE_BOOKS: readonly BibleBook[] = [
  ot("GEN", "Genesis", 50),
  ot("EXO", "Exodus", 40),
  ot("LEV", "Leviticus", 27),
  ot("NUM", "Numbers", 36),
  ot("DEU", "Deuteronomy", 34),
  ot("JOS", "Joshua", 24),
  ot("JDG", "Judges", 21),
  ot("RUT", "Ruth", 4),
  ot("1SA", "1 Samuel", 31),
  ot("2SA", "2 Samuel", 24),
  ot("1KI", "1 Kings", 22),
  ot("2KI", "2 Kings", 25),
  ot("1CH", "1 Chronicles", 29),
  ot("2CH", "2 Chronicles", 36),
  ot("EZR", "Ezra", 10),
  ot("NEH", "Nehemiah", 13),
  ot("EST", "Esther", 10),
  ot("JOB", "Job", 42),
  ot("PSA", "Psalms", 150),
  ot("PRO", "Proverbs", 31),
  ot("ECC", "Ecclesiastes", 12),
  ot("SNG", "Song of Solomon", 8),
  ot("ISA", "Isaiah", 66),
  ot("JER", "Jeremiah", 52),
  ot("LAM", "Lamentations", 5),
  ot("EZK", "Ezekiel", 48),
  ot("DAN", "Daniel", 12),
  ot("HOS", "Hosea", 14),
  ot("JOL", "Joel", 3),
  ot("AMO", "Amos", 9),
  ot("OBA", "Obadiah", 1),
  ot("JON", "Jonah", 4),
  ot("MIC", "Micah", 7),
  ot("NAM", "Nahum", 3),
  ot("HAB", "Habakkuk", 3),
  ot("ZEP", "Zephaniah", 3),
  ot("HAG", "Haggai", 2),
  ot("ZEC", "Zechariah", 14),
  ot("MAL", "Malachi", 4),
  nt("MAT", "Matthew", 28),
  nt("MRK", "Mark", 16),
  nt("LUK", "Luke", 24),
  nt("JHN", "John", 21),
  nt("ACT", "Acts", 28),
  nt("ROM", "Romans", 16),
  nt("1CO", "1 Corinthians", 16),
  nt("2CO", "2 Corinthians", 13),
  nt("GAL", "Galatians", 6),
  nt("EPH", "Ephesians", 6),
  nt("PHP", "Philippians", 4),
  nt("COL", "Colossians", 4),
  nt("1TH", "1 Thessalonians", 5),
  nt("2TH", "2 Thessalonians", 3),
  nt("1TI", "1 Timothy", 6),
  nt("2TI", "2 Timothy", 4),
  nt("TIT", "Titus", 3),
  nt("PHM", "Philemon", 1),
  nt("HEB", "Hebrews", 13),
  nt("JAS", "James", 5),
  nt("1PE", "1 Peter", 5),
  nt("2PE", "2 Peter", 3),
  nt("1JN", "1 John", 5),
  nt("2JN", "2 John", 1),
  nt("3JN", "3 John", 1),
  nt("JUD", "Jude", 1),
  nt("REV", "Revelation", 22),
];

const BY_ID = new Map(BIBLE_BOOKS.map((book) => [book.id, book]));

export const getBook = (id: string): BibleBook | undefined => BY_ID.get(id);
export const isBookId = (value: unknown): value is string =>
  typeof value === "string" && BY_ID.has(value);
