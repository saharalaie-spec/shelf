import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

let limits: typeof import("@/lib/limits");

beforeAll(async () => {
  process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "trove-limits-")), "test.db")}`;
  limits = await import("@/lib/limits");
});

describe("limits", () => {
  it("allows up to the limit, even when the requests arrive at once", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => limits.spend("test:burst", 5, limits.HOUR)));
    expect(results.filter(Boolean)).toHaveLength(5);
  });

  it("keeps each key apart", async () => {
    expect(await limits.spend("test:a", 1, limits.HOUR)).toBe(true);
    expect(await limits.spend("test:a", 1, limits.HOUR)).toBe(false);
    expect(await limits.spend("test:b", 1, limits.HOUR)).toBe(true);
  });

  it("starts counting again once the window has passed", async () => {
    expect(await limits.spend("test:window", 1, 50)).toBe(true);
    expect(await limits.spend("test:window", 1, 50)).toBe(false);
    await new Promise((r) => setTimeout(r, 80));
    expect(await limits.spend("test:window", 1, 50)).toBe(true);
  });

  it("refuses with a 429 when full", async () => {
    await limits.spendOrRefuse("test:refuse", 1, limits.HOUR, "Too many");
    await expect(limits.spendOrRefuse("test:refuse", 1, limits.HOUR, "Too many")).rejects.toMatchObject({ status: 429 });
  });

  it("reads the visitor's address from the forwarded header", () => {
    const req = (h: Record<string, string>) => new Request("https://mytrove.me", { headers: h });
    expect(limits.clientIp(req({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(limits.clientIp(req({ "x-real-ip": "203.0.113.8" }))).toBe("203.0.113.8");
    expect(limits.clientIp(req({}))).toBe("unknown");
  });
});

describe("cover links", () => {
  it("keeps secure links, upgrades plain ones, and drops anything else", async () => {
    const { safeCover } = await import("@/lib/trove");
    expect(safeCover("https://covers.openlibrary.org/b/id/1-M.jpg")).toBe("https://covers.openlibrary.org/b/id/1-M.jpg");
    expect(safeCover("http://books.google.com/x.jpg")).toBe("https://books.google.com/x.jpg");
    expect(safeCover("javascript:alert(1)")).toBeNull();
    expect(safeCover("data:image/png;base64,AAAA")).toBeNull();
    expect(safeCover("ftp://example.com/a.jpg")).toBeNull();
    expect(safeCover("not a url")).toBeNull();
    expect(safeCover(null)).toBeNull();
  });
});
