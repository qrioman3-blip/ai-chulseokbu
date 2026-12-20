import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _resetCache, grGet, GenRankError } from "../src/genrank.js";
import { rateLimited, warmRoute } from "../src/routes.js";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", etag: '"v1"' } });
const dailyLimit = () => new Response(JSON.stringify({ error: { code: "QUOTA" } }), { status: 429, headers: { "retry-after": "3600", "x-quota-remaining": "0" } });

describe("하루 한도와 저장해 둔 사본", () => {
  beforeEach(() => {
    _resetCache();
    vi.stubEnv("GENRANK_API_KEY", "test-key");
    vi.stubEnv("GENRANK_DISK_CACHE", "");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T10:00:00+09:00"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("새로 받을 때가 지나도 한도가 막히면 지난 사본을 '오래된 자료'로 보여 준다", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(ok({ n: 1 })).mockResolvedValueOnce(dailyLimit());
    vi.stubGlobal("fetch", fetch);
    const a = await grGet<{ n: number }>("/regions", {}, { maxAgeMs: 60_000 });
    expect(a.data.n).toBe(1);
    expect(a.receipt.stale).toBe(false);

    vi.setSystemTime(new Date("2026-12-21T10:05:00+09:00"));
    const b = await grGet<{ n: number }>("/regions", {}, { maxAgeMs: 60_000 });
    expect(b.data.n).toBe(1);
    expect(b.receipt.stale).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("한도가 막힌 뒤에는 풀릴 때까지 GenRank에 다시 묻지 않는다", async () => {
    const fetch = vi.fn().mockResolvedValue(dailyLimit());
    vi.stubGlobal("fetch", fetch);
    await expect(grGet("/categories", {}, {})).rejects.toMatchObject({ code: "DAILY_QUOTA" });
    await expect(grGet("/entities/search", { q: "a" }, {})).rejects.toBeInstanceOf(GenRankError);
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date("2026-12-21T11:01:00+09:00"));
    fetch.mockResolvedValueOnce(ok({ n: 2 }));
    const c = await grGet<{ n: number }>("/categories", {}, {});
    expect(c.data.n).toBe(2);
  });
});

describe("요청 제한과 미리 받기", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("찾기와 가게 화면은 따로 센다", () => {
    const req = new Request("https://x.test/find", { headers: { "x-forwarded-for": "203.0.113.9" } });
    for (let i = 0; i < 20; i++) expect(rateLimited(req, 20, "find")).toBe(false);
    expect(rateLimited(req, 20, "find")).toBe(true);
    expect(rateLimited(req, 40, "view")).toBe(false);
  });

  it("미리 받기는 CRON_SECRET이 맞을 때만", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const no = await warmRoute(new Request("https://x.test/cron/warm"));
    expect(no.status).toBe(401);
    const wrong = await warmRoute(new Request("https://x.test/cron/warm", { headers: { authorization: "Bearer nope" } }));
    expect(wrong.status).toBe(401);
  });
});

describe("없는 주소", () => {
  it("앱의 404 화면과 예시 가게 링크", async () => {
    const { route } = await import("../src/routes.js");
    const r = await route(new Request("https://x.test/api/app?__p=/nope/here"));
    expect(r.status).toBe(404);
    const t = await r.text();
    expect(t).toContain("없는 화면이에요");
    expect(t).toContain("/s/services-health-dental--gwangju/");
  });
});
