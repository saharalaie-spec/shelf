import type { Candidate, Hit, Kind } from "@/lib/types";
import { googleCid } from "@/lib/parse";
import { fold } from "@/lib/text";

/** Folded for comparing and for typed keys, in any script (lib/text.ts). */
export const normalize = fold;

/** Something added exactly as typed, for when the catalog doesn't know it. */
export function typedHit(kind: Kind, c: Candidate): Hit {
  const title = c.title.trim().replace(/^./, (ch) => ch.toUpperCase());
  // Book keys predate other collections, so they keep the original, un-prefixed form.
  const prefix = kind === "book" ? "typed:" : `typed:${kind}:`;
  // A spot from a Google Maps list keeps the exact place it came from.
  const cid = kind === "place" ? googleCid(c.mapUrl) : null;
  return {
    key: cid ? `gcid:${cid}` : `${prefix}${normalize(title)}|${normalize(c.author ?? "")}`,
    title,
    author: c.author?.trim() || null,
    year: c.year ?? null,
    coverUrl: kind === "book" && c.isbn ? `https://covers.openlibrary.org/b/isbn/${c.isbn}-M.jpg?default=false` : null,
    categories: kind === "screen" && c.format ? [c.format === "tv" ? "TV" : "Film"] : [],
  };
}
