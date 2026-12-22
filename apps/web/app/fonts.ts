import { Inter, Newsreader } from "next/font/google";

/** Interface text. */
export const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

/**
 * Headings, sermons and Scripture. Without the optical-size axis, which more
 * than doubles the download.
 */
export const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
  display: "swap",
});

/** Loaded only by pages that show italics, after the content. */
export const newsreaderItalic = Newsreader({
  subsets: ["latin"],
  style: "italic",
  variable: "--font-newsreader-italic",
  display: "swap",
  preload: false,
});
