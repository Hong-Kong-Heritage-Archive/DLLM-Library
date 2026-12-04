/**
 * Lightweight title matching shared by SearchBar autocomplete.
 * Mirrors backend ItemService token rules enough for typos like
 * "good light moon" → "Goodnight Moon".
 */

const SKIP = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "with",
  "is",
  "are",
  "by",
  "as",
  "it",
  "this",
  "that",
]);

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    let prev = i + 1;
    for (let j = 0; j < b.length; j++) {
      const cur =
        a[i] === b[j] ? row[j] : 1 + Math.min(row[j], row[j + 1], prev);
      row[j] = prev;
      prev = cur;
    }
    row[b.length] = prev;
  }
  return row[b.length];
}

function tokenize(name: string): string[] {
  if (!name) return [];
  const tokens = new Set<string>();
  const parts = name
    .toLowerCase()
    .split(/[\s\p{P}\p{S}]+/u)
    .filter(Boolean);
  const latinOrNumbers = /\p{Script=Latin}|\p{Nd}/u;

  for (const part of parts) {
    let cur = "";
    for (const ch of part) {
      if (latinOrNumbers.test(ch)) {
        cur += ch;
      } else {
        if (cur && !SKIP.has(cur)) {
          tokens.add(cur);
          cur = "";
        }
        tokens.add(ch);
      }
    }
    if (cur && !SKIP.has(cur)) tokens.add(cur);
  }
  return Array.from(tokens).filter(Boolean);
}

function isHanToken(token: string): boolean {
  return /\p{Script=Han}/u.test(token);
}

function tokenMatches(indexToken: string, queryToken: string): boolean {
  if (indexToken === queryToken) return true;

  // Single-char and Han tokens: exact match only.
  // Edit-distance ≤ 1 would otherwise treat every other Han char (or digit
  // like "2") as a match for a one-char query such as "我".
  if (
    queryToken.length <= 1 ||
    indexToken.length <= 1 ||
    isHanToken(queryToken) ||
    isHanToken(indexToken)
  ) {
    return false;
  }

  // Prefix only (good → goodnight). Trailing pieces like "night" must not match.
  if (queryToken.length >= 3 && indexToken.startsWith(queryToken)) {
    return true;
  }
  if (
    Math.abs(indexToken.length - queryToken.length) <= 1 &&
    editDistance(indexToken, queryToken) <= 1
  ) {
    return true;
  }
  return false;
}

/** True when query is a substring of title, or all query tokens fuzzy-match title tokens. */
export function titleMatchesSearchQuery(title: string, query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const lowerTitle = title.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  if (lowerTitle.includes(lowerQuery) || title.includes(trimmed)) {
    return true;
  }
  const titleTokens = tokenize(title);
  const queryTokens = tokenize(trimmed);
  if (queryTokens.length === 0) return true;
  return queryTokens.every((qt) =>
    titleTokens.some((tt) => tokenMatches(tt, qt)),
  );
}
