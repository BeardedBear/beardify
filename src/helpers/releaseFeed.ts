import { http } from "@/helpers/http";
import { hasSupabase, restUrl, SUPABASE_HEADERS } from "@/helpers/supabase";

/**
 * A row of the `releases` table, filled daily by the scrapers at
 * https://github.com/BeardedBear/scrap.
 *
 * Deliberately named after the table and not after a site: a row is one record, merged
 * from however many sites listed it, and a reader should not have to know which.
 */
export interface FeedRelease {
  album: string;
  artist: string;
  /** Artwork URL, built by whichever scraper wrote the row, or null when it has none. */
  cover_url: null | string;
  /** Lowercased, space-separated, e.g. ["metal", "post metal"]. Usually several. */
  genres: string[];
  /** First of the month, "YYYY-MM-01" — the sources state no day. */
  month: string;
  /** The score out of 100, or null when no source published one. */
  rating: null | number;
  /**
   * The row's key upstream: "artist|album|month", normalized. Stable across runs and
   * unique in the table, which is what makes it usable as an id on this side. A site's
   * own id is not stored — it is unique per site and never across them, so it could
   * not survive the table taking more than one source.
   */
  release_key: string;
}

/**
 * Supabase caps every response at 1000 rows, and the window outgrew that: two months
 * of per-genre imports ran to 996 rows and left October 4. So the feed is read in
 * pages of this size until one comes back short.
 */
const PAGE_ROWS = 1000;

const REST_URL = restUrl("releases");

/**
 * Releases published since `since`.
 *
 * The whole window, every genre in it, paged past the row cap above; the page filters
 * what it got. Selecting genres server-side only
 * bought a smaller payload that was never large, at the price of a feed that could
 * not show what it had not been told to ask for.
 *
 * Failures are raised, not swallowed into an empty array. Zero rows is a legitimate
 * answer — a window with nothing new in it — so the two have to stay tellable apart:
 * flattening them left the caller reading "no releases" off a broken request and
 * offering a Try again button for a feed that was never going to fill.
 * @param since - Oldest month to include, "YYYY-MM-DD"
 * @param until - Newest month to include, "YYYY-MM-DD". Some sources list records
 * months ahead of release; those wait until their month comes round.
 * @returns The matching rows, possibly none
 * @throws When the feed is not configured, or the request fails
 */
export async function getFeedReleases(since: string, until: string): Promise<FeedRelease[]> {
  if (!hasSupabase()) throw new Error("The release feed is not configured");

  const rows: FeedRelease[] = [];

  for (let offset = 0; ; offset += PAGE_ROWS) {
    const params = new URLSearchParams({
      limit: String(PAGE_ROWS),
      month: `gte.${since}`,
      offset: String(offset),
      // release_key last: a total order, so no row lands on two pages or on none.
      order: "month.desc,rating.desc.nullslast,release_key",
      select: "release_key,artist,album,month,genres,rating,cover_url",
    });
    // PostgREST ANDs a column's repeated filters.
    params.append("month", `lte.${until}`);

    const page = await http.get(`${REST_URL}?${params}`, { headers: SUPABASE_HEADERS }).json<FeedRelease[]>();
    rows.push(...page);
    if (page.length < PAGE_ROWS) return rows;
  }
}
