import { HTTPError } from "ky";

import { Coords, SetlistPage } from "@/@types/Setlistfm";
import { http } from "@/helpers/http";
import { remember } from "@/helpers/requestCache";

// Relayed: setlist.fm has no CORS and the key stays server-side (netlify/functions/setlistfm.mts).
// ponytail: no Tauri path — the desktop build has no function host, so the tab stays empty there.
// The shared key allows 2 req/s and 1440 a day, so a replayed 429/503 only burns more. One
// retry on 502/504 only: api.setlist.fm drops connections now and then (502 from the dev
// proxy, 504 "unreachable" from the relay), and those usually never reached the quota.
// Timeout above the relay's own 10 s, so its 504 comes back instead of a client abort.
const setlistfmClient = http.extend({
  baseUrl: `${location.origin}/.netlify/functions/setlistfm/`,
  retry: { limit: 1, retryOnTimeout: false, statusCodes: [502, 504] },
  timeout: 12_000,
});

/**
 * Great-circle distance (haversine), good to a few km — plenty for "is it near me".
 * @param from - First point
 * @param to - Second point
 * @returns Distance in kilometres
 */
export function distanceKm(from: Coords, to: Coords): number {
  const rad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = rad(to.lat - from.lat);
  const dLon = rad(to.lon - from.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * Get one page (20 items, newest first) of an artist's setlists.
 * @param musicbrainzId - setlist.fm keys artists by MusicBrainz ID
 * @param page - 1-based page number
 * @param countryCode - ISO 3166-1 alpha-2 code to filter on, empty for every country
 * @param signal - Cancels the request when the artist or country changes
 * @returns The page (empty on 404, setlist.fm's "no setlist matching"), or null when the request failed
 */
export async function getSetlists(
  musicbrainzId: string,
  page = 1,
  countryCode = "",
  signal?: AbortSignal,
): Promise<null | SetlistPage> {
  const searchParams: Record<string, number | string> = { artistMbid: musicbrainzId, p: page };
  if (countryCode) searchParams.countryCode = countryCode;
  try {
    return await remember(`setlistfm:${musicbrainzId}|${page}|${countryCode}`, async () => {
      try {
        return await setlistfmClient.get("search/setlists", { searchParams, signal }).json<SetlistPage>();
      } catch (error) {
        if (error instanceof HTTPError && error.response.status === 404) {
          return { itemsPerPage: 20, page, setlist: [], total: 0 };
        }
        throw error;
      }
    }, signal);
  } catch {
    return null;
  }
}

/**
 * Convert setlist.fm's "dd-MM-yyyy" event date to ISO "yyyy-MM-dd".
 * @param eventDate - Date as returned by setlist.fm
 * @returns ISO date, or the input unchanged when it doesn't match
 */
export function setlistDate(eventDate: string): string {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(eventDate);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : eventDate;
}
