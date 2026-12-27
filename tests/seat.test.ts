// 같은 자리: 폐업한 가게 주소에 지금 영업 중인 다른 가게, 새로 연 가게 주소의 옛 가게
import { describe, expect, it } from "vitest";
import { beforeAt, isRoad, namedWeeks, nowAt, roadKey, unitOf, type Seat } from "../src/seat.js";
import { nowLine, seatLedger } from "../src/views/seat.js";
import type { LicenseRecord } from "../src/license.js";
import type { Results } from "../src/genrank.js";

const ADDR = "제주특별자치도 제주시 한경면 일주서로 4611";
const rec = (o: Partial<LicenseRecord>): LicenseRecord => ({
  name: "", status: "영업/정상", detailStatus: "", open: true, roadAddress: ADDR, lotAddress: "",
  licensedOn: "", closedOn: "", kind: "", service: "휴게음식점", ...o,
});
// 2026-12 확인한 실제 인허가 기록 모양 (휴게음식점, 같은 지하1층)
const ultra = rec({ name: "울트라마린", status: "폐업", open: false, roadAddress: `${ADDR}, 지하1층`, licensedOn: "20180622", closedOn: "20260604" });
const utua = rec({ name: "우투아(UTUA)", roadAddress: `${ADDR}, 지하1층`, licensedOn: "20260812" });
const upstairs = rec({ name: "한경 김밥", roadAddress: `${ADDR}, 2층`, licensedOn: "20260901" });
const olderOpen = rec({ name: "옛날부터 카페", roadAddress: `${ADDR}, 지하1층`, licensedOn: "20190301" });
const seat: Seat = { key: ADDR, records: [ultra, utua, upstairs, olderOpen], complete: true, checkedAt: "2026-12-27T00:00:00Z" };

const CLAUDE = "anthropic/claude-haiku-5.5";
const GPT = "openai/gpt-6-luna";
const week = (w: string, resp: { model: string; names: [string, number][] }[]): Results => ({
  meta: {} as Results["meta"], question: { id: "q", slug: "s", text: "", region_id: "r", categories: [] }, week_start: w, models: [], entities: [],
  responses: resp.map((x) => ({ model_id: x.model, measured_at: w, week_start: w, response_text: "", status: "ok", citations: [], entities: x.names.map(([name, rank]) => ({ id: name, name, rank })) as never })),
});

describe("같은 자리 주소", () => {
  it("층·호·괄호를 빼고 길 이름 + 건물 번호만 남긴다", () => {
    expect(roadKey(`${ADDR}, 지하1층`)).toBe(ADDR);
    expect(roadKey("서울특별시 마포구 잔다리로6길 20-9, 로이스퀘어 1층 (서교동)")).toBe("서울특별시 마포구 잔다리로6길 20-9");
    expect(unitOf(`${ADDR}, 지하1층`)).toBe("지하1층");
    expect(unitOf(ADDR)).toBe("");
    // 새빌(1~2층 제1호) 자리의 베이크하우스운포피우(1,2층 제1호): 구분 기호만 다르다
    expect(unitOf("제주특별자치도 제주시 애월읍 평화로 1529, 1~2층 제1호")).toBe(unitOf("제주특별자치도 제주시 애월읍 평화로 1529, 1,2층 제1호"));
    expect(unitOf("제주특별자치도 제주시 애월읍 평화로 1529, 1층 제2호")).not.toBe(unitOf("제주특별자치도 제주시 애월읍 평화로 1529, 1,2층 제1호"));
    expect(isRoad(ADDR)).toBe(true);
    expect(isRoad("제주특별자치도 제주시 한경면 판포리 1234")).toBe(false);
  });
});

describe("폐업한 가게 자리에 지금 있는 가게", () => {
  it("같은 층에서 폐업 뒤에 허가받은 다른 이름만 (다른 층, 폐업 전부터 있던 곳은 뺀다)", () => {
    expect(nowAt({ name: "울트라 마린", address: ultra.roadAddress, closedOn: ultra.closedOn }, seat).map((r) => r.name)).toEqual(["우투아(UTUA)"]);
  });
  it("층이 안 적힌 폐업 기록이면 같은 건물 전체에서 찾는다", () => {
    expect(nowAt({ name: "울트라 마린", address: ADDR, closedOn: "20260604" }, seat).map((r) => r.name)).toEqual(["한경 김밥", "우투아(UTUA)"]);
  });
  it("줄 하나: 지금 가게 이름·허가일, AI가 그 이름을 몇 주 불렀는지", () => {
    const html = nowLine(seat, [utua], [{ week: "2026-12-20", named: false, models: [] }, { week: "2026-12-13", named: false, models: [] }]);
    expect(html).toContain("같은 자리 지금");
    expect(html).toContain("우투아(UTUA)");
    expect(html).toContain("2026.08.12 허가");
    expect(html).toContain("최근 2주 동안 <b>한 번도 안 나왔어요</b>");
    const named = nowLine(seat, [utua], [{ week: "2026-12-20", named: true, rank: 1, models: ["네이버 AI 브리핑"] }, { week: "2026-12-13", named: false, models: [] }]);
    expect(named).toContain("최근 2주 중 1주 AI 답에 나왔어요(네이버 AI 브리핑, 이번 주 1번째)");
    expect(nowLine(undefined, [])).toContain("찾는 중");
    // 폐업 이틀 뒤 허가: 이름만 바꾼 같은 가게일 수도 있다고 적는다
    const soon = rec({ name: "풍류 소제", licensedOn: "2024-02-07" });
    expect(nowLine(seat, [soon], undefined, "20240205")).toContain("폐업 2일 뒤 허가라 같은 가게가 이름을 바꿨을 수도 있어요");
    expect(nowLine(seat, [utua], undefined, "20260604")).not.toContain("이름을 바꿨을");
    expect(nowLine(seat, [])).toContain("영업 중인 다른 가게 기록은 없어요");
  });
});

describe("새로 연 가게 자리의 옛 가게", () => {
  it("같은 층에서 이 가게 허가 전에 문 닫은 다른 이름", () => {
    expect(beforeAt(utua, seat).map((r) => r.name)).toEqual(["울트라마린"]);
    expect(beforeAt(upstairs, seat)).toEqual([]); // 2층은 지하1층 옛 가게와 다른 자리
  });
  it("이름을 주마다 AI 답에서 찾고, 패널 밖 AI는 세지 않는다", () => {
    const results = [
      week("2026-12-20", [{ model: CLAUDE, names: [["울트라 마린", 1]] }, { model: GPT, names: [["울트라마린 카페", 3]] }, { model: "serpapi/bing-copilot", names: [["우투아", 1]] }]),
      week("2026-12-13", [{ model: CLAUDE, names: [["다른 카페", 1]] }]),
    ];
    const ws = namedWeeks("울트라마린", results);
    expect(ws.map((w) => w.named)).toEqual([true, false]);
    expect(ws[0].rank).toBe(1);
    expect(ws[0].models).toEqual(["Claude", "ChatGPT"]);
    expect(namedWeeks("우투아(UTUA)", results).every((w) => !w.named)).toBe(true);
  });
  it("출석부: 옛 이름으로 부른 주와 지금 가게 줄, 할 일", () => {
    const results = [
      week("2026-12-20", [{ model: CLAUDE, names: [["울트라 마린", 1]] }]),
      week("2026-12-13", [{ model: CLAUDE, names: [["울트라 마린", 2]] }]),
      week("2026-12-06", []),
    ];
    const html = seatLedger({
      seat, me: utua, myName: "우투아", myWeeks: namedWeeks("우투아", results),
      before: [{ r: ultra, weeks: namedWeeks(ultra.name, results) }],
      place: "제주", category: "카페", questionSrc: "/questions/x/results", slug: "places-cafes--jeju",
    });
    // 옛 가게 지도 링크에 GenRank 가게 id를 달아, 누르면 휴대폰이 기억했다가 다음 측정 뒤 첫 화면에서 보여 준다
    expect(html).toContain('data-rep="places-cafes--jeju|울트라 마린"');
    expect(html).toContain("같은 자리 출석부");
    expect(html).toContain("AI는 이 자리를 3주 중 2주, 옛 가게 이름 ‘울트라마린’으로 불렀어요.");
    expect(html).toContain("우투아는 한 번도 안 불렸어요");
    expect(html).toContain("이번 주에도 Claude가 1번째로 불렀어요");
    expect(html).toContain("2026.06.04 폐업");
    expect(html).toContain('class="seatrow mine"');
    expect(html).toContain("폐업");
    expect(html.match(/class="gwk"/g)?.length).toBe(6);
    expect(html).toContain("스마트플레이스에 우투아 등록");
  });
  it("옛 가게가 없으면 그렇다고만, 기록을 아직 못 찾았으면 기다리라고", () => {
    const empty: Seat = { ...seat, records: [utua] };
    expect(seatLedger({ seat: empty, me: utua, myName: "우투아", myWeeks: [], before: [], place: "제주", category: "카페", questionSrc: "" })).toContain("문 닫은 다른 가게 기록은 없어요");
    expect(seatLedger({ me: utua, myName: "우투아", myWeeks: [], before: [], place: "제주", category: "카페", questionSrc: "" })).toContain("찾는 중");
  });
});
