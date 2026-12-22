import { http } from "@/helpers/http";
import { remember } from "@/helpers/requestCache";

/**
 * A parsed EasyTimeline band-members graph (the "<timeline>" / "{{#tag:timeline}}"
 * block found on many Wikipedia band articles). This is by far the richest member
 * timeline source when present: per-member, per-role dated segments.
 */
export interface WikiTimeline {
  /** Members in display order */
  bars: WikiTimelineBar[];
  /** Role id -> color + legend label */
  colors: Record<string, WikiTimelineColor>;
  /** Album / release markers (vertical lines) */
  events: WikiTimelineEvent[];
  /** Range start, fractional year */
  from: number;
  /** Per-member role segments */
  segments: WikiTimelineSegment[];
  /** Range end, fractional year */
  till: number;
}

interface WikiTimelineBar {
  id: string;
  name: string;
}

interface WikiTimelineColor {
  color: string;
  legend: string;
}

interface WikiTimelineEvent {
  colorId: string;
  date: number;
}

interface WikiTimelineSegment {
  barId: string;
  colorId: string;
  from: number;
  /** true when the segment has no explicit end (member still active) */
  openEnded: boolean;
  /** true for thin overlay stripes (secondary roles, EasyTimeline width < default) */
  thin: boolean;
  till: number;
}

/**
 * EasyTimeline named colors mapped to CSS values tuned for a dark UI.
 */
const EASYTIMELINE_COLORS: Record<string, string> = {
  black: "#2b2b2b",
  blue: "#3b7fe2",
  brightgreen: "#5fd35f",
  claret: "#9b2d4f",
  coral: "#e2735a",
  drabgreen: "#6b8e23",
  gray: "#8a8a8a",
  green: "#2e9e4f",
  grey: "#8a8a8a",
  lightorange: "#f3b96a",
  lightpurple: "#b39ddb",
  limegreen: "#7ad13a",
  magenta: "#c0399b",
  oceanblue: "#2a6fb0",
  orange: "#e2922e",
  pink: "#f0a8be",
  powderblue: "#9ec9e2",
  purple: "#9b59b6",
  red: "#e2574c",
  redorange: "#e2562e",
  skyblue: "#6fb7e2",
  tan1: "#cdab7e",
  tan2: "#e0c9a6",
  teal: "#1f9e8a",
  white: "#d8d8d8",
  yellow: "#e2cb2e",
};

const DEFAULT_BAR_WIDTH = 13;

/** "Members", in the languages Wikipedia most commonly uses for band-member sections/lists. */
const MEMBERS_WORD = "members?|membres?|mitglieder|miembros|membri|membros";

/** Template names (across languages) Wikipedia uses to point readers to a fuller article. */
const MAIN_ARTICLE_TEMPLATES = [
  "main", "main article", "further", "see also",
  "article détaillé", "voir aussi",
  "hauptartikel", "siehe auch",
  "artículo principal", "véase también",
  "voce principale", "vedi anche",
  "artigo principal", "ver também",
].join("|");

/**
 * Fetch and parse a Wikipedia band article's EasyTimeline members graph.
 * @param wikipediaUrl - Full Wikipedia URL (any language; English usually has the graph)
 * @param signal - Aborts the requests when the caller moves on (e.g. artist navigation)
 * @returns The parsed timeline, or null when the article has no timeline block
 */
export async function getWikipediaTimeline(
  wikipediaUrl: string,
  signal?: AbortSignal,
): Promise<null | WikiTimeline> {
  try {
    return await remember(`wikipedia-timeline:${wikipediaUrl}`, () => loadWikipediaTimeline(wikipediaUrl, signal), signal);
  } catch {
    return null;
  }
}

/**
 * Extract the raw EasyTimeline DSL from either `<timeline>...</timeline>` or the
 * parser-function form `{{#tag:timeline|...}}` (brace-aware for the latter).
 */
function extractTimelineBlock(wikitext: string): null | string {
  const tagMatch = wikitext.match(/<timeline>([\s\S]*?)<\/timeline>/);
  if (tagMatch) return tagMatch[1];

  const marker = "{{#tag:timeline|";
  const start = wikitext.indexOf(marker);
  if (start === -1) return null;

  let depth = 2;
  let i = start + marker.length;
  const contentStart = i;
  while (i < wikitext.length && depth > 0) {
    if (wikitext.startsWith("{{", i)) {
      depth += 2;
      i += 2;
    } else if (wikitext.startsWith("}}", i)) {
      depth -= 2;
      i += 2;
    } else {
      i += 1;
    }
  }
  return wikitext.slice(contentStart, i - 2);
}

/** Fetch a Wikipedia article's raw wikitext via the parse API. */
async function fetchWikitext(lang: string, title: string, signal?: AbortSignal): Promise<null | string> {
  const params = new URLSearchParams({
    action: "parse",
    format: "json",
    formatversion: "2",
    origin: "*",
    page: title,
    prop: "wikitext",
  });

  const response = await http.get(`https://${lang}.wikipedia.org/w/api.php?${params.toString()}`, { signal });
  const data = await response.json<{ parse?: { wikitext?: string } }>();
  return data.parse?.wikitext ?? null;
}

/**
 * Find a linked dedicated members article (e.g. "List of X band members"). Checked, in
 * order of confidence: a {{main}}/{{see also}}-style template (any common per-language
 * alias) inside the members section, the same as plain "Main article:" prose, then any
 * wikilink anywhere whose title reads like a members list (a few non-English title
 * conventions included, since not every Wikipedia edition writes this in English).
 */
function findDedicatedMembersPage(wikitext: string): null | string {
  const membersSection = sectionSlice(wikitext, `^==\\s*(?:band\\s+)?(?:${MEMBERS_WORD})\\s*==`) ?? wikitext;

  const templateMatch = membersSection.match(
    new RegExp(`\\{\\{\\s*(?:${MAIN_ARTICLE_TEMPLATES})\\s*\\|\\s*([^}|]+?)\\s*(?:\\||\\}\\})`, "i"),
  );
  if (templateMatch) return templateMatch[1].trim();

  const proseMatch = membersSection.match(
    /(?:main article|further information)\s*:?\s*\[\[\s*([^\]|]+?)\s*(?:\||\]\])/i,
  );
  if (proseMatch) return proseMatch[1].trim();

  const linkMatch = wikitext.match(
    new RegExp(
      `\\[\\[\\s*((?:List of|Liste (?:de|des|du|der)|Anexo:|Lista d[ei])[^\\]|]*?(?:${MEMBERS_WORD}))\\s*(?:\\||\\]\\])`,
      "i",
    ),
  );
  return linkMatch ? linkMatch[1].trim() : null;
}

/** The uncached work behind {@link getWikipediaTimeline}; throws when a request fails. */
async function loadWikipediaTimeline(wikipediaUrl: string, signal?: AbortSignal): Promise<null | WikiTimeline> {
  const urlMatch = wikipediaUrl.match(/https?:\/\/(\w+)\.wikipedia\.org\/wiki\/(.+)/);
  if (!urlMatch) return null;

  const [, lang, encodedTitle] = urlMatch;
  const title = decodeURIComponent(encodedTitle);

  const wikitext = await fetchWikitext(lang, title, signal);
  if (!wikitext) return null;

  const ownBlock = extractTimelineBlock(wikitext);
  const ownBlockResult = ownBlock ? parseEasyTimeline(ownBlock) : null;
  if (ownBlockResult) return ownBlockResult;

  // Bands with a large lineup history (e.g. The Smashing Pumpkins) split members out to a
  // dedicated "List of X band members" article; it holds the full timeline, while the main
  // article only links to it and lists a short (often incomplete) members summary. Prefer it.
  const dedicatedTitle = findDedicatedMembersPage(wikitext);
  if (dedicatedTitle) {
    const dedicatedWikitext = await fetchWikitext(lang, dedicatedTitle, signal);
    const dedicatedResult = dedicatedWikitext ? parseWikitextTimeline(dedicatedWikitext) : null;
    if (dedicatedResult) return dedicatedResult;
  }

  return parseBandMembersSection(wikitext);
}

/**
 * Split an EasyTimeline line into its `key:value` attributes (quoted values kept whole).
 */
function parseAttrs(line: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /(\w+):("[^"]*"|\S+)/g;
  let match: null | RegExpExecArray;
  while ((match = re.exec(line)) !== null) {
    attrs[match[1].toLowerCase()] = match[2].replace(/^"|"$/g, "");
  }
  return attrs;
}

/**
 * Fallback parser: extract member timelines from a Wikipedia "Band members" section
 * when no EasyTimeline block is present. Handles lines like:
 *   * [[Name|Display]] – instruments (2007–present)
 *   * [[Name]] – guitar (2007–2022; died 2022)
 */
function parseBandMembersSection(wikitext: string): null | WikiTimeline {
  const section = sectionSlice(wikitext, `^==\\s*(?:band\\s+)?(?:${MEMBERS_WORD})\\s*==`);
  if (!section) return null;

  const COLOR_IDS = [
    "blue", "green", "orange", "red", "purple", "teal", "coral", "yellow", "skyblue", "limegreen",
  ] as const;

  const bars: WikiTimelineBar[] = [];
  const segments: WikiTimelineSegment[] = [];
  const roleColorMap = new Map<string, string>();
  const barRoles = new Map<string, string>();
  let colorIdx = 0;
  let minYear = Infinity;
  let maxYear = -Infinity;

  for (const rawLine of section.split("\n")) {
    if (!rawLine.startsWith("*") || rawLine.startsWith("**")) continue;

    const line = stripWikiMarkup(rawLine.slice(1).trim());

    // Name – role (YYYY–YYYY) or (YYYY–present)
    const dashIdx = line.search(/\s[–—-]\s/);
    if (dashIdx === -1) continue;
    const name = line.slice(0, dashIdx).trim();
    const rest2 = line.slice(dashIdx + 1).replace(/^[–—-]\s*/, "").trim();

    const dateMatch = rest2.match(/\((\d{4})\s*[–—-]\s*(\d{4}|present)/i);
    if (!dateMatch) continue;

    const fromYear = parseInt(dateMatch[1]);
    const openEnded = /present/i.test(dateMatch[2]);
    const tillYear = openEnded ? todayFraction() : parseInt(dateMatch[2]);

    if (isNaN(fromYear)) continue;

    // Role: text between dash and opening paren, take primary instrument (before first comma)
    const roleRaw = rest2.slice(0, rest2.indexOf("(")).trim();
    const role = roleRaw.split(/[,(]/)[0].trim().toLowerCase() || "member";
    const colorId = role.replace(/\W+/g, "_");

    const barId = `m${bars.length}`;
    const existing = bars.find((b) => b.name === name);
    const actualBarId = existing ? existing.id : barId;
    if (!existing) {
      bars.push({ id: barId, name });
      barRoles.set(barId, role);
    }

    if (!roleColorMap.has(role)) {
      roleColorMap.set(role, COLOR_IDS[colorIdx++ % COLOR_IDS.length]);
    }

    minYear = Math.min(minYear, fromYear);
    maxYear = Math.max(maxYear, tillYear);

    segments.push({ barId: actualBarId, colorId, from: fromYear, openEnded, thin: false, till: tillYear });
  }

  if (bars.length === 0 || segments.length === 0) return null;

  // Group bars by role (like EasyTimeline), sort by role then by earliest start
  const roleOrder = [...new Set(bars.map((b) => barRoles.get(b.id) ?? "member"))];
  const earliestStart = new Map<string, number>();
  for (const s of segments) {
    const current = earliestStart.get(s.barId);
    if (current === undefined || s.from < current) earliestStart.set(s.barId, s.from);
  }
  bars.sort((a, b) => {
    const roleA = barRoles.get(a.id) ?? "member";
    const roleB = barRoles.get(b.id) ?? "member";
    const idxA = roleOrder.indexOf(roleA);
    const idxB = roleOrder.indexOf(roleB);
    if (idxA !== idxB) return idxA - idxB;
    return (earliestStart.get(a.id) ?? 0) - (earliestStart.get(b.id) ?? 0);
  });

  const colors: Record<string, WikiTimelineColor> = {};
  for (const [role, colorName] of roleColorMap) {
    const colorId = role.replace(/\W+/g, "_");
    colors[colorId] = { color: EASYTIMELINE_COLORS[colorName] ?? "#8a8a8a", legend: role };
  }

  return {
    bars,
    colors,
    events: [],
    from: Math.floor(minYear),
    segments,
    till: Math.ceil(maxYear),
  };
}

/**
 * Parse the EasyTimeline DSL into a structured, render-ready model.
 */
function parseEasyTimeline(block: string): null | WikiTimeline {
  const lines = block.split("\n");

  const formatMatch = block.match(/DateFormat\s*=\s*(\S+)/);
  const format = (formatMatch?.[1] ?? "mm/dd/yyyy").toLowerCase();

  // Period range (fallback to a wide span if absent)
  const periodFrom = block.match(/Period\s*=\s*from:(\S+)/)?.[1];
  const periodTill = block.match(/Period[^\n]*till:(\S+)/)?.[1];
  const range = { from: 2000, till: todayFraction() };
  range.from = periodFrom ? (toFractionalYear(periodFrom, format, range) ?? range.from) : range.from;
  range.till = periodTill ? (toFractionalYear(periodTill, format, range) ?? range.till) : range.till;

  const colors: Record<string, WikiTimelineColor> = {};
  const bars: WikiTimelineBar[] = [];
  const events: WikiTimelineEvent[] = [];
  // Raw widths kept aside: "thin" is relative to the widest plotted bar, which the DSL
  // only makes known once every line has been read.
  const plotted: { seg: Omit<WikiTimelineSegment, "thin">; width: number }[] = [];

  // EasyTimeline is stateful: inside PlotData / LineData a line carrying only `color:` or
  // `width:` sets the default for every following entry that omits them.
  let section = "";
  let defaultColor = "";
  let defaultWidth = DEFAULT_BAR_WIDTH;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    const sectionMatch = line.match(/^(\w+)\s*=/);
    if (sectionMatch) {
      section = sectionMatch[1].toLowerCase();
      defaultColor = "";
      defaultWidth = DEFAULT_BAR_WIDTH;
      continue;
    }

    const colorMatch = line.match(/^id:(\S+)\s+value:(\S+(?:\([^)]*\))?)(?:\s+legend:(\S+))?/);
    if (colorMatch) {
      const [, id, value, legend] = colorMatch;
      // EasyTimeline color ids are case-insensitive; normalize so plot `color:` refs match
      colors[id.toLowerCase()] = { color: resolveColor(value), legend: (legend ?? id).replace(/_/g, " ") };
      continue;
    }

    const barMatch = line.match(/^bar:(\S+)\s+text:\s*"?([^"]+?)"?\s*$/);
    if (barMatch && !line.includes("from:")) {
      bars.push({ id: barMatch[1], name: barMatch[2].trim() });
      continue;
    }

    if (section !== "plotdata" && section !== "linedata") continue;

    const attrs = parseAttrs(line);

    // No entry key on the line: it only carries defaults for the entries below it.
    if (attrs.bar === undefined && attrs.at === undefined) {
      if (attrs.color) defaultColor = attrs.color.toLowerCase();
      if (attrs.width) defaultWidth = parseInt(attrs.width, 10);
      continue;
    }

    const colorId = (attrs.color ?? defaultColor).toLowerCase();

    if (attrs.at !== undefined) {
      const date = toFractionalYear(attrs.at, format, range);
      if (date !== null && colorId) events.push({ colorId, date });
      continue;
    }

    if (attrs.from === undefined || attrs.till === undefined) continue;
    const fromYear = toFractionalYear(attrs.from, format, range);
    const tillYear = toFractionalYear(attrs.till, format, range);
    if (fromYear === null || tillYear === null) continue;

    plotted.push({
      seg: {
        barId: attrs.bar,
        colorId,
        from: fromYear,
        openEnded: attrs.till === "end" || attrs.till.includes("#time"),
        till: tillYear,
      },
      width: attrs.width ? parseInt(attrs.width, 10) : defaultWidth,
    });
  }

  const maxWidth = Math.max(...plotted.map((p) => p.width), 0);
  const segments = plotted.map(({ seg, width }) => ({ ...seg, thin: width < maxWidth }));

  if (bars.length === 0 || segments.length === 0) return null;

  return { bars, colors, events, from: Math.floor(range.from), segments, till: Math.ceil(range.till) };
}

/** Try the EasyTimeline block, falling back to the "Band members" section list. */
function parseWikitextTimeline(wikitext: string): null | WikiTimeline {
  const block = extractTimelineBlock(wikitext);
  if (block) {
    const result = parseEasyTimeline(block);
    if (result) return result;
  }
  return parseBandMembersSection(wikitext);
}

/**
 * Resolve an EasyTimeline color token to a CSS color. Handles named colors
 * (e.g. "red", "gray(0.6)") and explicit `rgb(r,g,b)` values, where EasyTimeline
 * components are 0–1 floats (also tolerates 0–255 integers).
 */
function resolveColor(token: string): string {
  const lower = token.toLowerCase();

  if (/^#[0-9a-f]{3,8}$/.test(lower)) return lower;

  const rgbMatch = lower.match(/^rgb\(([^)]+)\)/);
  if (rgbMatch) {
    const parts = rgbMatch[1].split(",").map((p) => parseFloat(p.trim()));
    if (parts.length === 3 && parts.every((n) => !isNaN(n))) {
      const [r, g, b] = parts.map((n) => Math.min(255, Math.max(0, Math.round(n <= 1 ? n * 255 : n))));
      return `rgb(${r}, ${g}, ${b})`;
    }
  }

  const name = lower.split("(")[0];
  return EASYTIMELINE_COLORS[name] ?? "#8a8a8a";
}

/** Slice out a `==Heading==` section (up to the next same-or-higher-level heading). */
function sectionSlice(wikitext: string, headingPattern: string): null | string {
  const start = wikitext.search(new RegExp(headingPattern, "im"));
  if (start === -1) return null;
  const rest = wikitext.slice(start);
  const nextSection = rest.match(/\n==(?!=)[^=]/);
  return nextSection ? rest.slice(0, nextSection.index) : rest;
}

/**
 * Strip Wikipedia wikitext markup, leaving plain text.
 */
function stripWikiMarkup(text: string): string {
  return text
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, "")
    .replace(/<ref[^/]*\/>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/'{2,3}/g, "")
    .replace(/{{[^}]*}}/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
}

/**
 * Today as a fractional year.
 */
function todayFraction(): number {
  const now = new Date();
  return now.getFullYear() + now.getMonth() / 12 + (now.getDate() - 1) / 365;
}

/**
 * Convert an EasyTimeline date token to a fractional year, honoring the
 * DateFormat and the start/end keywords (and the {{#time}} = today value).
 */
function toFractionalYear(
  token: string,
  format: string,
  range: { from: number; till: number },
): null | number {
  const value = token.trim();
  if (value === "start") return range.from;
  if (value === "end") return range.till;
  if (value.includes("#time")) return todayFraction();

  // Full date with separators, e.g. mm/dd/yyyy or dd/mm/yyyy
  const parts = value.split(/[/.-]/).map((p) => parseInt(p, 10));
  if (parts.some((n) => isNaN(n))) {
    const yearOnly = parseInt(value, 10);
    return isNaN(yearOnly) ? null : yearOnly;
  }

  if (parts.length === 1) return parts[0];

  let year: number;
  let month: number;
  let day: number;
  if (format.startsWith("dd")) {
    [day, month, year] = parts;
  } else if (format.startsWith("yyyy")) {
    [year, month, day] = parts;
  } else {
    [month, day, year] = parts;
  }
  return year + (month - 1) / 12 + (day - 1) / 365;
}
