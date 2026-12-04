import "server-only";
import { categorizePodcast } from "./genres";
import type { Hit } from "./types";
import { fold } from "./text";
import { catalogLocale } from "./locale";

const TIMEOUT_MS = 7000;
const cache = new Map<string, { at: number; hits: Hit[] }>();
const CACHE_TTL_MS = 60 * 60 * 1000;

/** Search Apple's podcast directory (free, no key). Throws if iTunes can't be reached. */
export async function searchPodcasts(text: string, limit = 8): Promise<Hit[]> {
  const term = text.trim();
  if (!term) return [];
  const key = JSON.stringify([term.toLowerCase(), limit]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.hits;
  const hits = await itunesPodcasts(term, limit);
  cache.set(key, { at: Date.now(), hits });
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return hits;
}

type ITunesPodcast = {
  collectionId?: number;
  collectionName?: string;
  artistName?: string;
  artworkUrl600?: string;
  artworkUrl100?: string;
  primaryGenreName?: string;
  genres?: string[];
  releaseDate?: string;
  /** Episodes so far: a real show has dozens or hundreds; a copycat with the same name, one or two. */
  trackCount?: number;
};

export async function itunesPodcasts(term: string, limit: number): Promise<Hit[]> {
  const params = new URLSearchParams({
    media: "podcast",
    entity: "podcast",
    // Which country's Apple Podcasts directory (lib/locale.ts); shows from everywhere are in each.
    country: catalogLocale().country,
    limit: String(Math.min(Math.max(limit * 2, 10), 50)),
    term,
  });
  const res = await fetch(`https://itunes.apple.com/search?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`iTunes ${res.status}`);
  const data = (await res.json()) as { results?: ITunesPodcast[] };
  const results = (data.results ?? []).filter((p) => p.collectionId && p.collectionName);
  const episodes = new Map(results.map((p) => [`itunes:pod:${p.collectionId}`, p.trackCount ?? 0]));
  const hits = results.map((p) => ({
    key: `itunes:pod:${p.collectionId}`,
    title: p.collectionName!,
    author: p.artistName || null,
    year: null,
    coverUrl: artwork(p),
    categories: categorizePodcast([p.primaryGenreName ?? "", ...(p.genres ?? [])].filter(Boolean)),
  }));
  return rankPodcasts(hits, term, (h) => episodes.get(h.key) ?? 0)
    .filter((h) => related(h, term))
    .slice(0, limit);
}

/**
 * Whether a show has anything to do with the search: a word of it in the title or host (or a word starting with one
 * of the search's longer words). Apple answers a misspelling ("hardcore histroy") with unrelated shows; better to show
 * none, so "Add as typed" is offered.
 */
export function related(h: Hit, term: string) {
  const want = norm(term).split(" ").filter((w) => w.length > 1);
  const have = norm(`${h.title} ${h.author ?? ""}`).split(" ");
  return !want.length || want.some((w) => have.some((x) => x === w || (w.length >= 3 && x.startsWith(w))));
}

function artwork(p: ITunesPodcast) {
  const url = p.artworkUrl600 ?? p.artworkUrl100?.replace("100x100bb", "600x600bb");
  return url ? url.replace(/^http:/, "https:") : null;
}

const norm = (s: string) =>
  fold(s.replace(/['’]/g, "").replace(/&/g, " and ")).replace(/^(the|a|an) /, "");

/**
 * The show they mean first: how well the title matches ("The Daily" for "the daily"), how established the show is
 * (Apple lists one-episode copycats named exactly like famous shows: "How I built this", 1 episode, would otherwise
 * beat "How I Built This with Guy Raz", 893), and Apple's own order. Drops duplicate keys.
 */
export function rankPodcasts(hits: Hit[], text: string, episodes: (h: Hit) => number = () => 0): Hit[] {
  const wanted = norm(text);
  const match = (h: Hit) => {
    const title = norm(h.title);
    if (wanted && title === wanted) return 6;
    if (wanted && title.startsWith(`${wanted} `)) return 4;
    return 0;
  };
  const unique = [...new Map(hits.map((h) => [h.key, h])).values()];
  return unique
    .map((h, i) => ({ h, s: match(h) + Math.min(Math.log2(episodes(h) + 1), 10) * 0.8 - i * 0.3 }))
    .sort((a, b) => b.s - a.s)
    .map(({ h }) => h);
}
