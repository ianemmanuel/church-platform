/**
 * TO CONFIRM WITH THE CHURCH.
 *
 * The site's own words, in one place. The headline, mission line and values
 * come from the design mockup and are stand-ins until the church approves or
 * replaces them. The church's name and logo live in `@repo/ui/lib/brand` and
 * `@repo/ui/components/brand`.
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
    secondary: { label: "Start a reading plan", href: "/plans" },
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
  footerVerse: {
    text: "Therefore go and make disciples of all nations.",
    reference: "Matthew 28:19",
  },
} as const;

/**
 * PLACEHOLDERS: illustrations, not photographs. Replace each file with a real
 * photo of the same name and size and nothing else has to change.
 */
export const SITE_IMAGES = {
  hero: {
    src: "/images/hero-sunrise-placeholder.jpg",
    width: 2400,
    height: 1500,
  },
  openBible: {
    src: "/images/open-bible-placeholder.jpg",
    width: 1400,
    height: 1050,
  },
} as const;
