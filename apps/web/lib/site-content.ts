import { BRAND } from "@repo/ui/lib/brand";
import welcome from "@/images/bible-by-the-water.jpg";
import hero from "@/images/hero.jpg";
import openBible from "@/images/open-bible.jpg";

/**
 * TO CONFIRM WITH THE CHURCH.
 *
 * The site's own words, in one place. The headline, mission line and values
 * come from the design reference and stay provisional until the church
 * approves or replaces them. The church's name and logo live in
 * `@repo/ui/lib/brand` and `@repo/ui/components/brand`; its address, service
 * times and contact details are in `church-details.ts`.
 */
export const SITE_CONTENT = {
  description:
    "Bible-based sermons, reading plans and church news, open to everyone.",
  hero: {
    motto: "Love God. Love people. Make disciples.",
    /** The middle part is set in italics. */
    headline: {
      before: "Helping people find",
      italic: "and follow",
      after: "Jesus.",
    },
    mission:
      "We exist to glorify God by helping people become fully devoted followers of Jesus Christ.",
    primary: { label: "Explore sermons", href: "/sermons" },
    secondary: { label: "Get involved", href: "/about#get-involved" },
  },
  values: [
    {
      key: "bible",
      title: "Bible-centered",
      text: "Rooted in Scripture and guided by truth.",
    },
    {
      key: "community",
      title: "Community focused",
      text: "Doing life together in faith and love.",
    },
    {
      key: "grace",
      title: "Grace filled",
      text: "You don’t have to have it all together.",
    },
    {
      key: "purpose",
      title: "Purpose driven",
      text: "Created for a purpose. Living on mission.",
    },
  ],
  plans: {
    title: "Start your spiritual journey",
    text: "Follow a reading plan, take private notes, and grow in your relationship with God, one day at a time.",
    action: "Explore plans",
  },
  visit: {
    title: "You are welcome here",
    text: `Whether you have followed Jesus for years or are only starting to ask questions, there is room for you at ${BRAND.name}.`,
    action: "Plan a visit",
  },
  about: {
    intro: `${BRAND.name} (${BRAND.initials}) is a church centered on the Bible. Everything here, from the sermons to the reading plans, is meant to help you know Scripture and follow Jesus.`,
    welcome: [
      "If you are thinking about joining us for the first time, we would love to meet you. You do not need to know anyone, or know the Bible, before you come.",
      "Until then, you can get to know us here. Read a recent sermon, or start a reading plan and go at your own pace.",
    ],
  },
  footerVerse: {
    text: "Therefore go and make disciples of all nations.",
    reference: "Matthew 28:19",
  },
} as const;

/**
 * Real photographs, free to use (CC0): sources in `docs/image-credits.md`.
 * They set a mood and do not show the church, so nothing on the site may
 * present them as the church. To use the church's own photograph, replace the
 * file in `apps/web/images` and keep its name. They are imported, not served
 * from `public`, so a replaced file is never hidden by an old cached copy.
 */
export const SITE_IMAGES = { hero, openBible, welcome } as const;
