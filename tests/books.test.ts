import { afterEach, describe, expect, it, vi } from "vitest";
import { findBooks, matchCandidates, matchShare, pickMatch, searchText, splitTitleAuthor } from "@/lib/books";

describe("splitTitleAuthor", () => {
  it("splits on 'by' and spaced dashes only", () => {
    expect(splitTitleAuthor("Meditations by Marcus Aurelius")).toEqual({ title: "Meditations", author: "Marcus Aurelius" });
    expect(splitTitleAuthor("Catch-22")).toEqual({ q: "Catch-22" });
  });
});

describe("matchCandidates (offline catalog)", () => {
  it("matches by ISBN, title + author, and loose titles", async () => {
    const results = await matchCandidates([
      { title: "anything", isbn: "9780679733737" },
      { title: "beyond good", author: "nietzsche" },
      { title: "sapiens" },
      { title: "a book that does not exist" },
    ]);
    expect(results.map((r) => r.match?.title ?? null)).toEqual([
      "The Myth of Sisyphus",
      "Beyond Good and Evil",
      "Sapiens",
      null,
    ]);
    expect(results[1].match?.categories).toContain("Philosophy");
  });
});

describe("a book read from a photo", () => {
  const hit = (title: string, author: string | null) => ({ key: `t:${title}`, title, author, year: null, coverUrl: null, categories: [] });

  it("is only matched to a book with that title, subtitle or not", () => {
    expect(pickMatch({ title: "Sapiens: A Brief History of Humankind" }, [hit("Sapiens", "Yuval Noah Harari")])?.title).toBe("Sapiens");
    expect(pickMatch({ title: "The Overstory" }, [hit("Overstory: A Novel", "Richard Powers")])?.title).toBe("Overstory: A Novel");
    // A loosely related result is no match at all, rather than a wrong book.
    expect(pickMatch({ title: "The Remains of the Day" }, [hit("A Day in the Life", "Someone"), hit("Remains", "Else")])).toBeNull();
  });

  it("prefers the author read, and skips another author's book of the same name", () => {
    const hits = [hit("Circe", "Somebody Else"), hit("Circe", "Madeline Miller")];
    expect(pickMatch({ title: "Circe", author: "Madeline Miller" }, hits)?.author).toBe("Madeline Miller");
    expect(pickMatch({ title: "Circe", author: "Madeline Miller" }, [hit("Circe", "Somebody Else")])).toBeNull();
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("matching what you typed", () => {
  it("counts each word, the last one as the start of a word", () => {
    expect(matchShare("take the lea", "Take the Lead")).toBe(1);
    expect(matchShare("take the lea", "Bible")).toBe(0);
    expect(matchShare("dune herbert", "Dune", "Frank Herbert")).toBe(1);
    // Only the last word can be half typed.
    expect(matchShare("tak the lead", "Take the Lead")).toBeCloseTo(2 / 3);
  });
});

describe("book search", () => {
  it("puts the book you're typing ahead of a famous one that doesn't match", async () => {
    vi.stubEnv("BOOKS_PROVIDER", "live");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const q = new URL(String(input)).searchParams.get("q") ?? "";
        asked.push(q);
        // Open Library's own answers: the plain words find the Bible first; the half word, Take the Lead.
        const bible = { key: "/works/OL1W", title: "Bible", author_name: ["Bible"], edition_count: 4000, cover_i: 1 };
        const lead = { key: "/works/OL2W", title: "Take the Lead", author_name: ["Someone"], edition_count: 3 };
        const leader = { key: "/works/OL3W", title: "Take the Leader's Path", edition_count: 2 };
        return Response.json({ docs: q.endsWith("*") ? [lead, leader, bible] : [bible] });
      }),
    );
    const hits = await findBooks({ q: "Take the lea", typing: true }, 5);
    expect(asked.sort()).toEqual(["Take the lea", "Take the lea*"]);
    expect(hits.map((h) => h.title)).toEqual(["Take the Lead", "Take the Leader's Path", "Bible"]);

    // Matching an import's titles makes no half-word search (Google Books is asked too, as Open Library had no match).
    asked.length = 0;
    await findBooks({ q: "Take the lead" }, 5);
    expect(asked).not.toContain("Take the lead*");
    expect(asked[0]).toBe("Take the lead");
  });

  it("asks Google Books too when nothing on Open Library matches all you typed, like the author", async () => {
    vi.stubEnv("BOOKS_PROVIDER", "live");
    const hosts: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = new URL(String(input));
        hosts.push(url.hostname);
        if (url.hostname === "openlibrary.org") {
          return Response.json({ docs: [{ key: "/works/OL5W", title: "Take the Lead", author_name: ["Someone Else"], edition_count: 9 }] });
        }
        return Response.json({
          items: [
            { id: "g1", volumeInfo: { title: "Take the Lead", authors: ["Betsy Myers"], publishedDate: "2011-09-13" } },
            // The one Open Library already had: not listed twice.
            { id: "g2", volumeInfo: { title: "Take the Lead", authors: ["Someone Else"] } },
          ],
        });
      }),
    );
    const hits = await findBooks({ q: "Take the lead betsy myers", typing: true }, 5);
    expect(hits.map((h) => [h.title, h.author])).toEqual([
      ["Take the Lead", "Betsy Myers"],
      ["Take the Lead", "Someone Else"],
    ]);
    expect(hits[1].key).toBe("ol:/works/OL5W");
    expect(hosts).toContain("www.googleapis.com");

    // When Open Library has it, Google isn't asked.
    hosts.length = 0;
    await findBooks({ q: "Take the lead someone", typing: true }, 5);
    expect(hosts.every((h) => h === "openlibrary.org")).toBe(true);
  });

  it("finds a translated classic filed under its original title, by the edition you typed", async () => {
    vi.stubEnv("BOOKS_PROVIDER", "live");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = new URL(String(input));
        if (url.hostname !== "openlibrary.org") return Response.json({ items: [] });
        asked.push(url.searchParams.get("q") ?? "");
        expect(url.searchParams.get("fields")).toMatch(/editions\.title/);
        return Response.json({
          docs: [
            { key: "/works/OL1W", title: "Dog Heart Healthy Cookbook", author_name: ["Someone"], edition_count: 30 },
            {
              key: "/works/OL2W",
              title: "Sobachʹe serdt︠s︡e",
              author_name: ["Mikhail Bulgakov"],
              edition_count: 90,
              editions: { docs: [{ title: "Heart of a Dog", cover_i: 77 }] },
            },
          ],
        });
      }),
    );
    const hits = await searchText("Heart of a Dog by Bulgakov", 5, { typing: true });
    // Asked as one search, "by" left out.
    expect(asked).toContain("Heart of a Dog Bulgakov");
    expect(hits[0]).toMatchObject({ title: "Heart of a Dog", author: "Mikhail Bulgakov", coverUrl: "https://covers.openlibrary.org/b/id/77-M.jpg" });
  });

  it("still answers when the half-word search fails", async () => {
    vi.stubEnv("BOOKS_PROVIDER", "live");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const q = new URL(String(input)).searchParams.get("q") ?? "";
        if (q.endsWith("*")) return new Response("bad query", { status: 400 });
        return Response.json({ docs: [{ key: "/works/OL9W", title: "Piranesi", edition_count: 40 }] });
      }),
    );
    expect((await findBooks({ q: "Piranesi", typing: true }, 5)).map((h) => h.title)).toEqual(["Piranesi"]);
  });
});

describe("books in Persian (and any script)", () => {
  it("match their catalog entry", async () => {
    const { matchShare, sameTitle, titleOverlap, pickMatch } = await import("@/lib/books");
    const title = "صخره یقین در اقیانوس شک";
    expect(matchShare(title, "صخره يقين در اقيانوس شك", "")).toBe(1);
    expect(sameTitle(title, `${title}: رمان`)).toBe(true);
    expect(sameTitle("بوف کور", "صخره یقین")).toBe(false);
    expect(titleOverlap(title, title)).toBe(1);
    const hits = [
      { key: "gb:1", title: "بوف کور", author: "صادق هدایت", year: null, coverUrl: null, categories: [] },
      { key: "gb:2", title: "صخره يقين در اقيانوس شك", author: null, year: null, coverUrl: null, categories: [] },
    ];
    expect(pickMatch({ title }, hits)?.key).toBe("gb:2");
    expect(pickMatch({ title: "Война и мир" }, [{ ...hits[0], key: "ol:3", title: "Война и мир" }])?.key).toBe("ol:3");
  });
});

describe("authors in another script", () => {
  it("don't make the same book look like another one", () => {
    const hit = { key: "ol:/works/1", title: "بوف کور", author: "Ṣādiq Hidāyat", year: 1962, coverUrl: null, categories: [] };
    expect(pickMatch({ title: "بوف کور", author: "صادق هدایت" }, [hit])?.key).toBe("ol:/works/1");
    // Both in Latin letters and different: still another book.
    expect(pickMatch({ title: "Circe", author: "Madeline Miller" }, [{ ...hit, title: "Circe", author: "Somebody Else" }])).toBeNull();
  });
});
