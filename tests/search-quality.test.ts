import { afterEach, describe, expect, it, vi } from "vitest";
import { aboutAnother } from "@/lib/books";
import { catalogLocale, photonLanguage } from "@/lib/locale";
import { rankPodcasts } from "@/lib/podcasts";
import { parseScreenQuery } from "@/lib/screen";
import type { Hit } from "@/lib/types";

const hit = (key: string, title: string): Hit => ({ key, title, author: null, year: null, coverUrl: null, categories: [] });

describe("podcasts", () => {
  it("put the real show ahead of one-episode copycats with its exact name", () => {
    const real = hit("a", "How I Built This with Guy Raz");
    const copy = hit("b", "How I built this");
    const eps: Record<string, number> = { a: 893, b: 1 };
    expect(rankPodcasts([real, copy], "how i built this", (h) => eps[h.key]).map((h) => h.key)).toEqual(["a", "b"]);
    // Two real shows: the exact name still wins.
    const daily = hit("c", "The Daily");
    const beast = hit("d", "The Daily Beast Podcast");
    expect(rankPodcasts([beast, daily], "the daily", (h) => (h.key === "c" ? 2500 : 900)).map((h) => h.key)).toEqual(["c", "d"]);
  });
});

describe("books about other books", () => {
  it("are recognised unless that's what was typed", () => {
    expect(aboutAnother("Summary of Atomic Habits by James Clear", "atomic habits")).toBe(true);
    expect(aboutAnother("Educated: Study Guide", "educated")).toBe(true);
    expect(aboutAnother("Atomic Habits Journal", "atomic habits")).toBe(true);
    expect(aboutAnother("Atomic Habits Journal", "atomic habits journal")).toBe(false);
    expect(aboutAnother("Atomic Habits", "atomic habits")).toBe(false);
    expect(aboutAnother("The Summary of Everything", "summary")).toBe(false);
  });
});

describe("film & TV", () => {
  it("reads US or UK at the end as which version, not the title", () => {
    expect(parseScreenQuery("the office us").title).toBe("the office");
    expect(parseScreenQuery("Queer as Folk (UK)").title).toBe("Queer as Folk");
    expect(parseScreenQuery("Us").title).toBe("Us");
    expect(parseScreenQuery("Dune 2021")).toMatchObject({ title: "Dune", year: 2021 });
  });
});

describe("country and language for the catalogs", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("default to the US and English, and take a two-letter setting", () => {
    vi.stubEnv("TROVE_COUNTRY", "");
    vi.stubEnv("TROVE_LANGUAGE", "");
    expect(catalogLocale()).toEqual({ country: "US", language: "en" });
    vi.stubEnv("TROVE_COUNTRY", "ca");
    vi.stubEnv("TROVE_LANGUAGE", "FR");
    expect(catalogLocale()).toEqual({ country: "CA", language: "fr" });
    vi.stubEnv("TROVE_COUNTRY", "Canada");
    expect(catalogLocale().country).toBe("US");
  });
  it("ask Photon for local names in a language it doesn't name places in", () => {
    expect(photonLanguage("en")).toBe("en");
    expect(photonLanguage("fa")).toBe("default");
  });
});

describe("spots when the map service is down", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("come from OpenStreetMap's own search instead", async () => {
    const { searchSpots } = await import("@/lib/places");
    const hosts: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = new URL(String(input));
        hosts.push(url.host);
        if (url.host === "photon.komoot.io") return new Response("busy", { status: 503 });
        return Response.json([
          { osm_type: "node", osm_id: 42, category: "amenity", type: "restaurant", name: "Katz's Delicatessen", lat: "40.722", lon: "-73.987", address: { road: "East Houston Street", house_number: "205", suburb: "Lower East Side", city: "New York", country: "United States" } },
        ]);
      }),
    );
    const area = { name: "New York", country: "United States", lat: 40.71, lon: -74.0, bbox: [-74.26, 40.49, -73.7, 40.92] as [number, number, number, number] };
    const hits = await searchSpots("Katz's", area, 5);
    expect(hits.map((h) => [h.title, h.author, h.key])).toEqual([["Katz's Delicatessen", "Lower East Side", "osm:N42"]]);
    expect(hosts).toContain("nominatim.openstreetmap.org");
  });
});
