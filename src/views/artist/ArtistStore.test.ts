import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearRequestCache } from "@/helpers/requestCache";
import { useArtist } from "@/views/artist/ArtistStore";

// Read when the helpers are imported. Set here so the test covers the same sources
// on a machine with no keys as on Netlify, which has them and runs the suite.
vi.hoisted(() => {
  vi.stubEnv("VITE_DISCOGS_TOKEN", "test");
  vi.stubEnv("VITE_LASTFM_API_KEY", "test");
});

const requests: string[] = [];
let failing = "";

/** Every source the artist page reads, reduced to the fields the store needs. */
const ANSWERS: [string, unknown][] = [
  ["spotify:artists/a1/albums?include_groups=album", { items: [album("Fortitude"), album("Terra")], next: null }],
  ["spotify:artists/a1/albums?include_groups=compilation", { items: [], next: null }],
  ["spotify:artists/a1/albums?market", { items: [], next: null }],
  ["spotify:artists/a1/top-tracks", { tracks: [{ id: "t1" }] }],
  ["spotify:artists/a1/related-artists", { artists: [{ id: "a2" }] }],
  ["spotify:artists/a1", { id: "a1", name: "Gojira" }],
  ["/musicbrainz/url", { relations: [{ artist: { id: "mb1", name: "Gojira" }, "target-type": "artist" }] }],
  ["/musicbrainz/artist/mb1", {
    id: "mb1",
    name: "Gojira",
    relations: [
      { "target-type": "url", type: "wikidata", url: { resource: "https://www.wikidata.org/wiki/Q1" } },
      { "target-type": "url", type: "discogs", url: { resource: "https://www.discogs.com/artist/7" } },
    ],
  }],
  ["/musicbrainz/release-group", {
    "release-group-count": 1,
    "release-groups": [{ id: "rg1", "primary-type": "EP", "secondary-types": [], title: "Terra" }],
  }],
  ["EntityData/Q1.json", { entities: { Q1: { id: "Q1", sitelinks: { enwiki: { badges: [], site: "enwiki", title: "Gojira" } } } } }],
  ["prop=text", { parse: { text: "<p>French metal band with <a href='/wiki/Joe_Duplantier'>Joe Duplantier</a></p>" } }],
  ["prop=wikitext", { parse: { wikitext: "No timeline here" } }],
  ["query.wikidata.org", { results: { bindings: [] } }],
  ["ws.audioscrobbler.com", { topalbums: { album: [{ name: "Fortitude" }] } }],
  ["api.discogs.com/artists/7/releases", { pagination: { pages: 1 }, releases: [] }],
  ["api.discogs.com/artists/7", { id: 7, members: [], name: "Gojira", profile: "" }],
];

function album(name: string): Record<string, unknown> {
  return { album_type: "album", available_markets: ["FR"], id: name, name, release_date: "2021", total_tracks: 10 };
}

function answer(url: string): unknown {
  requests.push(url);
  if (failing && url.includes(failing)) return null;
  return ANSWERS.find(([part]) => url.includes(part))?.[1] ?? null;
}

vi.mock("@/api", () => ({
  instance: (): unknown => ({
    get: async (url: string): Promise<unknown> => {
      const data = answer(`spotify:${url}`);
      if (!data) throw new Error("Spotify failure");
      return { data };
    },
  }),
}));

/** Same calls as ArtistPage.vue on mount, run until every source has settled. */
async function visit(): Promise<ReturnType<typeof useArtist>> {
  const store = useArtist();
  requests.length = 0;
  void store.clean();
  void store.getTopTracks("a1");
  void store.getRelatedArtists("a1");
  void store.fetchReleasePage("artists/a1/albums?include_groups=album&limit=50", "albums");
  void store.fetchReleasePage("artists/a1/albums?include_groups=compilation&limit=50", "albumsCompilation");
  void store.getSingles("a1");
  void store.getArtist("a1");
  // MusicBrainz requests are spaced 1.1 s apart; dynamic imports need real time on top
  await vi.waitFor(async () => {
    await vi.advanceTimersByTimeAsync(1100);
    expect(store.timelineLoading || store.musicbrainzLoading || store.reclassifying).toBe(false);
  });
  return store;
}

describe("coming back to an artist page", () => {
  beforeEach(() => {
    failing = "";
    clearRequestCache();
    setActivePinia(createPinia());
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async (input: Request) => {
      const data = answer(input.url);
      return new Response(JSON.stringify(data ?? {}), { status: data ? 200 : 400 });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows the same page without sending a single request", async () => {
    const first = await visit();
    expect(requests.length).toBeGreaterThanOrEqual(ANSWERS.length);
    const before = JSON.stringify(first.$state);

    const second = await visit();

    expect(requests).toEqual([]);
    expect(JSON.stringify(second.$state)).toBe(before);
    expect(second.wikipediaExtract).toContain("French metal band");
    expect(second.eps.map(({ name }) => name)).toEqual(["Terra"]);
  });

  it("asks again only for the source that failed", async () => {
    failing = "prop=text";
    expect((await visit()).wikipediaFailed).toBe(true);

    failing = "";
    const store = await visit();

    expect(requests.filter((url) => !url.includes("prop=text") && !url.includes("query.wikidata.org"))).toEqual([]);
    expect(store.wikipediaExtract).toContain("French metal band");
  });
});
