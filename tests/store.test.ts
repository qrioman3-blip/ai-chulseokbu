import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { store } from "../src/store.js";

describe("로컬 개발 저장소", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "store-"));
  afterEach(() => {
    delete process.env.DEV_CACHE_DIR;
  });
  it("DEV_CACHE_DIR가 없으면 저장하지 않는다", () => {
    expect(store("t")).toBeUndefined();
  });
  it("파일에 남겨서 서버를 다시 켜도 읽고, 기한이 지나면 버린다", async () => {
    process.env.DEV_CACHE_DIR = dir;
    const s = store("t")!;
    await s.set("a", { n: 1 }, { ttl: 60 });
    await s.set("b", 2, { ttl: -1 });
    expect(await s.get("a")).toEqual({ n: 1 });
    expect(await s.get("b")).toBeUndefined();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("배포 저장소 항목 이름", () => {
  it("한글 키도 헤더에 실을 수 있는 이름으로 바꾼다 (원문 한글은 헤더에 못 실어 저장이 실패했다)", async () => {
    const { asciiName } = await import("../src/store.js");
    const key = "places-cafes|제주특별자치도 제주시 한경면 일주서로 4611";
    expect(() => new Headers({ "x-vercel-cache-item-name": key })).toThrow();
    expect(() => new Headers({ "x-vercel-cache-item-name": asciiName(key) })).not.toThrow();
    expect(asciiName("a".repeat(500)).length).toBe(200);
  });
});

describe("뒤에서 도는 작업 표시", () => {
  it("시간 제한에 걸려 남은 표시는 오래되면 끝난 것으로 본다", async () => {
    const { Running } = await import("../src/running.js");
    const r = new Running(1000);
    r.add("a", 0);
    expect(r.has("a", 500)).toBe(true);
    expect(r.has("a", 1500)).toBe(false);
  });
});
