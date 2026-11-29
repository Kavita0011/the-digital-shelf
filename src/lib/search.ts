/**
 * Helpers for safely building PostgREST filter strings from user input.
 *
 * PostgREST treats `%`, `,`, `(`, `)`, `\`, quotes, `=` and other punctuation as
 * filter/operator syntax inside `.or()` expressions. Some punctuation sequences
 * can also make the filter parser reject the whole request. Interpolating a raw
 * search term would let a caller append conditions or break the query, so only
 * letters, numbers and whitespace survive. Trimming and truncating keep the
 * expression bounded, and column names must match a strict identifier allowlist.
 */

const UNSAFE_SEARCH_CHARS = /[^\p{L}\p{N}\s]/gu;
const COLUMN_IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

export function sanitizeSearchTerm(input: string, maxLength = 120): string {
  return input.trim().slice(0, maxLength).replace(UNSAFE_SEARCH_CHARS, " ").replace(/\s+/g, " ").trim();
}

function assertFilterColumn(column: string): void {
  if (!COLUMN_IDENTIFIER.test(column)) {
    throw new Error("Invalid PostgREST filter column");
  }
}

/**
 * Build an `.or()` expression matching `term` against two columns with
 * case-insensitive `ilike`. Only the term is caller-controlled; column names
 * are validated here as an extra defense-in-depth check at every call site.
 */
export function buildIlikeFilter(
  term: string,
  columnA: string,
  columnB: string,
  maxLength = 120,
): string {
  assertFilterColumn(columnA);
  assertFilterColumn(columnB);
  const safe = sanitizeSearchTerm(term, maxLength);
  return `${columnA}.ilike.%${safe}%,${columnB}.ilike.%${safe}%`;
}
