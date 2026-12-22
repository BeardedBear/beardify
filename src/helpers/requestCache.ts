/** How long an answer is reused before the source is asked again. */
export const REQUEST_CACHE_TTL_MS = 60 * 60 * 1000;

/** An artist page stores around 15 answers, so this keeps the last 20 or so artists. */
export const REQUEST_CACHE_MAX_ENTRIES = 300;

const entries = new Map<string, { expiresAt: number; value: unknown }>();

/** Drop every cached answer. */
export function clearRequestCache(): void {
  entries.clear();
}

/**
 * Reuse the answer to a read-only request for a while, in memory only: a reload starts clean.
 *
 * `load` must throw when the request fails. A failure is never stored, so the next visit
 * retries it, whereas a genuine "nothing found" (null, empty list) is an answer and is kept.
 * An aborted load is not stored either: some helpers return a partial result in that case.
 *
 * Callers share the stored value, so they must not mutate it.
 * @param key - Identifies the request, prefixed with its source (e.g. `discogs:artists/12`)
 * @param load - Performs the request, only called when no fresh answer is stored
 * @param signal - The abort signal `load` runs under
 * @returns The stored answer, or the one `load` just produced
 */
export async function remember<T>(key: string, load: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const entry = entries.get(key);
  // Removed then re-added on a hit, so the first key of the map is always the least recently used
  entries.delete(key);
  if (entry && entry.expiresAt > Date.now()) {
    entries.set(key, entry);
    return entry.value as T;
  }

  const value = await load();
  if (signal?.aborted) return value;

  entries.delete(key);
  entries.set(key, { expiresAt: Date.now() + REQUEST_CACHE_TTL_MS, value });
  if (entries.size > REQUEST_CACHE_MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
  return value;
}
