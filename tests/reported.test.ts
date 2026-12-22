import { describe, expect, it } from "vitest";
import { parseReported, reportStatus } from "../src/reported.js";
import { weeks } from "./helpers.js";

const ID = "b48ce791-79b5-4548-bbff-09268d13870c";

describe("내가 지도에 알린 곳", () => {
  it("질문 주소와 가게 id가 맞는 것만, 같은 것은 한 번, 10개까지 받는다", () => {
    const good = `services-health-dental--gwangju|${ID}`;
    expect(parseReported(`${good},${good},nope|x,../../etc|${ID},places-cafes--jeju|not-an-id`)).toEqual([{ slug: "services-health-dental--gwangju", id: ID }]);
    const many = Array.from({ length: 14 }, (_, i) => `places-cafes--jeju|${ID.slice(0, -2)}${String(i).padStart(2, "0")}`).join(",");
    expect(parseReported(many)).toHaveLength(10);
    expect(parseReported(null)).toEqual([]);
  });
  it("최신 측정 답에 그 가게가 나왔으면 어느 AI가 몇 번째로, 안 나왔으면 named: false", () => {
    const latest = weeks()[0];
    const s = reportStatus({ slug: "services-health-dental--gwangju", id: ID }, latest);
    expect(s.week).toBe(latest.week_start);
    expect(s.named).toBe(true);
    expect(s.models).toContain("Claude");
    expect(s.rank).toBe(1);
    const none = reportStatus({ slug: "services-health-dental--gwangju", id: "00000000-0000-0000-0000-000000000000" }, latest);
    expect(none).toMatchObject({ named: false, models: [], rank: null });
  });
});
