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

/** Visible rating used by SearchBar when the viewer is not logged in (Category I only). */
export const GUEST_VISIBLE_CONTENT_RATING = 1;

/** Compact item fields stored in the client title-search index for hidden rating filters. */
export interface ItemContentRatingMeta {
  contentRating: number;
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
 * Guests use GUEST_VISIBLE_CONTENT_RATING (1), not DEFAULT_CONTENT_RATING.
 *
 * Visibility rule: show when item.contentRating <= viewer threshold
 * (i.e. hide only when item.contentRating > threshold). Equal ratings stay visible,
 * so a Category I account can see Category I titles such as Goodnight Moon.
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
  const contentRatingChecked = meta.contentRatingChecked ?? false;
  const shadowBanned = meta.shadowBanned ?? false;
  const ownerId = meta.ownerId;

  if (
    viewer != null &&
    (viewer.role === "ADMIN" ||
      (viewer.id != null && ownerId != null && ownerId === viewer.id))
  ) {
    return false;
  }

  if (
    contentRating >= CONTENT_RATING_CENSOR_THRESHOLD &&
    !contentRatingChecked
  ) {
    return true;
  }

  const rawThreshold = viewer?.visibleContentRating;
  const parsedThreshold = Number(rawThreshold);
  const threshold =
    rawThreshold === null ||
    rawThreshold === undefined ||
    Number.isNaN(parsedThreshold)
      ? GUEST_VISIBLE_CONTENT_RATING
      : parsedThreshold;

  // Strict greater-than: rating == threshold must remain visible.
  if (contentRating > threshold) {
    return true;
  }

  if (shadowBanned) {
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
