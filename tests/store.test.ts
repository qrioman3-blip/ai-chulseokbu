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
