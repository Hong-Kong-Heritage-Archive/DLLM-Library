/**
 * Frontend mirror of functions/src/contentRatingDefaults.ts
 * Keep in sync with backend constants when they change.
 *
 * Hong Kong Motion Picture Rating System:
 *  - 0: Undefined
 *  - 1: Category I   — General audiences
 *  - 2: Category IIA — Not suitable for children
 *  - 3: Category IIB — Not suitable for young persons
 *  - 4: Category III — Adults only (requires admin approval)
 *  - 5: Category IV  — Explicitly restricted (requires admin approval)
 */

export const DEFAULT_CONTENT_RATING = 3;
export const CONTENT_RATING_CENSOR_THRESHOLD = 4;

/**
 * Visible rating for anonymous (not logged in) viewers — Category IIB (2B).
 * Keep in sync with backend DEFAULT_CONTENT_RATING for unauthenticated censoring.
 */
export const GUEST_VISIBLE_CONTENT_RATING = DEFAULT_CONTENT_RATING;

/**
 * Compact item fields from the public title-search index.
 * Prefer `isHidden` (server-precomputed). Legacy indexes may still ship
 * `contentRatingChecked` / `shadowBanned`; those are only used as fallback.
 */
export interface ItemContentRatingMeta {
  contentRating: number;
  /** True when shadow-banned or high rating awaiting admin check. */
  isHidden?: boolean;
  contentRatingChecked?: boolean;
  shadowBanned?: boolean;
  ownerId?: string;
}

export interface ContentRatingViewer {
  id?: string | null;
  role?: string | null;
  visibleContentRating?: number | null;
}

/**
 * Mirror of backend ItemService.shouldCensorItem for client-side SearchBar filtering.
 * - Anonymous viewers: GUEST_VISIBLE_CONTENT_RATING (Category IIB / 2B).
 * - Logged-in with missing/invalid visibleContentRating: DEFAULT_CONTENT_RATING (2B).
 * - Logged-in with a set visibleContentRating: that value.
 *
 * Visibility rule: show when item.contentRating <= viewer threshold
 * (i.e. hide only when item.contentRating > threshold). Equal ratings stay visible.
 */
export function shouldHideItemFromSearch(
  meta: ItemContentRatingMeta | undefined,
  viewer: ContentRatingViewer | null | undefined,
): boolean {
  // No per-item meta → do not hide here. SearchBar also skips filtering entirely when
  // the cached index has no itemMeta map (legacy index without ratings).
  if (!meta) {
    return false;
  }

  const contentRating = Number(meta.contentRating ?? DEFAULT_CONTENT_RATING);
  const ownerId = meta.ownerId;

  if (
    viewer != null &&
    (viewer.role === "ADMIN" ||
      (viewer.id != null && ownerId != null && ownerId === viewer.id))
  ) {
    return false;
  }

  // Prefer server-precomputed isHidden; fall back to legacy public-index flags.
  // Missing/undefined contentRatingChecked means unchecked (backend default).
  const alwaysHidden =
    meta.isHidden === true ||
    meta.shadowBanned === true ||
    (contentRating >= CONTENT_RATING_CENSOR_THRESHOLD &&
      meta.contentRatingChecked !== true);
  if (alwaysHidden) {
    return true;
  }

  const rawThreshold = viewer?.visibleContentRating;
  const parsedThreshold = Number(rawThreshold);
  const hasValidThreshold =
    rawThreshold !== null &&
    rawThreshold !== undefined &&
    !Number.isNaN(parsedThreshold);

  // Anonymous → guest 2B; logged-in without a set rating → default 2B.
  const threshold = hasValidThreshold
    ? parsedThreshold
    : viewer != null
      ? DEFAULT_CONTENT_RATING
      : GUEST_VISIBLE_CONTENT_RATING;

  // Strict greater-than: rating == threshold must remain visible.
  if (contentRating > threshold) {
    return true;
  }

  return false;
}

export interface ContentRatingOption {
  value: number;
  labelKey: string;
  color: "success" | "info" | "warning" | "error" | "default";
  /** Public path to the official HK rating SVG, or empty string if none exists */
  svg: string;
}

export const CONTENT_RATING_OPTIONS: ContentRatingOption[] = [
  {
    value: 1,
    labelKey: "contentRating.cat1",
    color: "success",
    svg: "/hk_film_picture_rating/Category_One.svg",
  },
  {
    value: 2,
    labelKey: "contentRating.cat2a",
    color: "info",
    svg: "/hk_film_picture_rating/Category_Two-A.svg",
  },
  {
    value: 3,
    labelKey: "contentRating.cat2b",
    color: "warning",
    svg: "/hk_film_picture_rating/Category_Two-B.svg",
  },
  {
    value: 4,
    labelKey: "contentRating.cat3",
    color: "error",
    svg: "/hk_film_picture_rating/Category_Three.svg",
  },
];

export function getContentRatingOption(
  value: number
): ContentRatingOption | undefined {
  return CONTENT_RATING_OPTIONS.find((o) => o.value === value);
}

export function getContentRatingLabel(value: number, t: (key: string, fallback: string) => string): string {
  const option = getContentRatingOption(value);
  if (!option) return String(value);
  return t(option.labelKey, option.labelKey);
}

export function getContentRatingColor(
  value: number
): ContentRatingOption["color"] {
  return getContentRatingOption(value)?.color ?? "default";
}

/**
 * Returns the public URL path to the HK rating SVG, or null if none exists.
 */
export function getContentRatingSvg(value: number): string | null {
  const svg = getContentRatingOption(value)?.svg;
  return svg && svg.length > 0 ? svg : null;
}
