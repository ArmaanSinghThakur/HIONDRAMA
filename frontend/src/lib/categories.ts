export interface CategoryMeta {
  slug: string;
  shortLabel: string;
  title: string;
  description: string;
  group: "region" | "genre";
}

export const REGION_CATEGORIES: CategoryMeta[] = [
  {
    slug: "trending",
    shortLabel: "Trending",
    title: "Trending Across Asia",
    description: "Most-watched Asian dramas dominating daily rankings",
    group: "region",
  },
  {
    slug: "airing-now",
    shortLabel: "Airing Now",
    title: "Currently Airing Simulcasts",
    description: "Fresh weekly episodes airing right now across Asia",
    group: "region",
  },
  {
    slug: "k-drama",
    shortLabel: "K-Drama",
    title: "Korean Dramas (K-Drama)",
    description: "Hallyu blockbusters, rom-coms & thrillers from Seoul",
    group: "region",
  },
  {
    slug: "c-drama",
    shortLabel: "C-Drama",
    title: "Chinese Dramas (C-Drama)",
    description: "Wuxia, Xianxia epics & modern urban romances",
    group: "region",
  },
  {
    slug: "thai-drama",
    shortLabel: "Thai & BL",
    title: "Thai & BL Dramas",
    description: "Top Thai series, youth romances & suspense dramas",
    group: "region",
  },
  {
    slug: "j-drama",
    shortLabel: "J-Drama",
    title: "Japanese Dramas (J-Drama)",
    description: "Live-action mysteries, slice-of-life & Tokyo romances",
    group: "region",
  },
  {
    slug: "top-rated",
    shortLabel: "Top Rated",
    title: "All-Time Highest Rated",
    description: "Critically acclaimed classics ranked highest by viewers",
    group: "region",
  },
];

export const GENRE_CATEGORIES: CategoryMeta[] = [
  {
    slug: "romance-comedy",
    shortLabel: "Rom-Com & Romance",
    title: "Rom-Com & Sweet Romance",
    description: "Heart-fluttering chemistry, contract marriages & office love",
    group: "genre",
  },
  {
    slug: "thriller-crime",
    shortLabel: "Crime & Thriller",
    title: "Crime, Revenge & Mystery",
    description: "Dark revenge plots, detectives & edge-of-your-seat suspense",
    group: "genre",
  },
  {
    slug: "fantasy-historical",
    shortLabel: "Fantasy & Wuxia",
    title: "Fantasy, Wuxia & Supernatural",
    description: "Immortal realms, time-travel, folklore & royal court epics",
    group: "genre",
  },
  {
    slug: "action-survival",
    shortLabel: "Action & Survival",
    title: "Action & Survival Games",
    description: "High-stakes survival, martial arts & undercover missions",
    group: "genre",
  },
  {
    slug: "youth-school",
    shortLabel: "Youth & Campus",
    title: "Youth, Campus & Coming-of-Age",
    description: "First love, high school rivalries, university life & friendships",
    group: "genre",
  },
  {
    slug: "medical-legal",
    shortLabel: "Medical & Law",
    title: "Medical, Law & Workplace",
    description: "Elite surgeons, sharp prosecutors & high-pressure careers",
    group: "genre",
  },
  {
    slug: "melodrama-family",
    shortLabel: "Melodrama & Life",
    title: "Heartfelt Melodrama & Life",
    description: "Emotional healing, tearjerkers & multi-generational stories",
    group: "genre",
  },
];

export const DRAMA_CATEGORIES: CategoryMeta[] = [
  ...REGION_CATEGORIES,
  ...GENRE_CATEGORIES,
];

export const COUNTRY_FILTERS = [
  { code: "ALL", label: "All Asia" },
  { code: "KR", label: "South Korea (K-Drama)" },
  { code: "CN", label: "China (C-Drama)" },
  { code: "TH", label: "Thailand (Thai/BL)" },
  { code: "JP", label: "Japan (J-Drama)" },
  { code: "TW", label: "Taiwan (TW-Drama)" },
];