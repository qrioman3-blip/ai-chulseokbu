// 주소로 찾기: 가게 이름 없이 도로명 주소로 그 자리의 옛 가게·지금 가게를 AI가 주마다 불렀는지
import { describe, expect, it } from "vitest";
import { roadOf, type Seat } from "../src/seat.js";
import { placeGroups } from "../src/service.js";
import { placeBlock, placePage } from "../src/views/place.js";
import { checkRoute, route } from "../src/routes.js";
import type { LicenseRecord } from "../src/license.js";
import type { Region, Results } from "../src/genrank.js";

const rec = (o: Partial<LicenseRecord>): LicenseRecord => ({
  name: "", status: "영업/정상", detailStatus: "", open: true, roadAddress: "", lotAddress: "",
  licensedOn: "", closedOn: "", kind: "", service: "일반음식점", ...o,
});
// 2027-01-01 공공데이터포털에서 cond[ROAD_NM_ADDR::LIKE]=수향길 31 로 찾은 실제 기록 모양
const pung = rec({ name: "풍뉴가", status: "폐업", open: false, roadAddress: "대전광역시 동구 수향길 31 (소제동)", licensedOn: "2019-07-09", closedOn: "2024-02-05" });
const sojae = rec({ name: "풍류 소제", roadAddress: "대전광역시 동구 수향길 31, 1층 (소제동)", licensedOn: "2024-02-07" });
const elsewhere = rec({ name: "남의 동네 카페", roadAddress: "경기도 어딘가시 수향길 31", licensedOn: "2020-01-01" });
const seat: Seat = { key: "수향길 31", records: [pung, sojae, elsewhere], complete: true, checkedAt: "2027-01-01T11:00:00Z" };
const daejeon = { id: "dj", slug: "daejeon", name_ko: "대전" } as Region;

const CLAUDE = "anthropic/claude-haiku-5.5";
const week = (w: string, names: [string, number][]): Results => ({
  meta: {} as Results["meta"], question: { id: "q", slug: "places-cafes--daejeon", text: "대전 카페 추천해 줘", region_id: "dj", categories: [] }, week_start: w, models: [], entities: [],
  responses: [{ model_id: CLAUDE, measured_at: w, week_start: w, response_text: "", status: "ok", citations: [], entities: names.map(([name, rank]) => ({ id: "e-" + name, name, rank })) as never }],
});
const results = ["2026-12-27", "2026-12-20", "2026-12-13"].map((w, i) => week(w, i < 2 ? [["풍뉴가", 3]] : []));

describe("주소로 찾기", () => {
  it("사람이 적은 주소에서 길 이름 + 건물 번호만 뗀다", () => {
    expect(roadOf("대전 동구 수향길 31")).toBe("수향길 31");
    expect(roadOf("대전광역시 동구 수향길 31 (소제동)")).toBe("수향길 31");
    expect(roadOf("대흥로 121번길 5")).toBe("대흥로121번길 5");
    expect(roadOf("둔산남로9번길 77, 그레이스힐 1층")).toBe("둔산남로9번길 77");
    expect(roadOf("대종로480")).toBe("대종로 480");
    // 지번 주소는 도로명 검색을 못 한다
    expect(roadOf("소제동 291-3")).toBe("");
  });

  it("이 지역 주소만 남기고, 문 닫은 곳과 지금 가게를 한 주소로 묶는다", () => {
    const { groups, outside } = placeGroups(seat, daejeon, undefined, results);
    expect(groups).toHaveLength(1);
    expect(groups[0].key).toBe("대전광역시 동구 수향길 31");
    expect(groups[0].closed.map((c) => c.r.name)).toEqual(["풍뉴가"]);
    expect(groups[0].open.map((c) => c.r.name)).toEqual(["풍류 소제"]);
    expect(outside).toBe(1);
  });

  it("옛 이름을 AI가 부르면 몇 주인지, 지도 폐업 알리기와 새 가게 등록 링크까지", () => {
    const { groups } = placeGroups(seat, daejeon, undefined, results);
    const h = placeBlock(groups[0], { place: "대전", category: "카페", slug: "places-cafes--daejeon", weeks: 3, questionSrc: "GET /api/v2/questions/places-cafes--daejeon/results" });
    expect(h).toContain("AI는 이 자리를 3주 중 2주, 문 닫은 ‘풍뉴가’로 불렀어요.");
    expect(h).toContain("지금 이 자리 풍류 소제는 한 번도 안 불렸어요.");
    expect(h).toContain("이번 주에도 Claude가 3번째로 불렀어요.");
    expect(h).toContain('data-rep="places-cafes--daejeon|e-풍뉴가"');
    expect(h).toContain("네이버 스마트플레이스에 풍류 소제 등록·수정");
    expect(h).toContain("cond[ROAD_NM_ADDR::LIKE]=수향길 31");
    expect(h).toContain("‘풍뉴가’ 폐업 2일 뒤 풍류 소제 허가가 나서, 같은 가게가 이름만 바꿨을 수도 있어요.");
  });

  it("찾는 중이면 20초마다 저절로 다시 열고, 다 찾으면 멈춘다", () => {
    const base = { road: "수향길 31", groups: [], outside: 0, weeks: 8, latestWeek: "2026-12-27", slug: "places-cafes--daejeon", place: "대전", category: "카페", region: "daejeon", categoryKey: "places-cafes", input: "수향길 31" };
    const wait = placePage(base);
    expect(wait).toContain('<meta http-equiv="refresh" content="20">');
    expect(wait).toContain("찾는 중이에요");
    const done = placePage({ ...base, seat, ...placeGroups(seat, daejeon, undefined, results) });
    expect(done).not.toContain("http-equiv");
    expect(done).toContain('<meta name="robots" content="noindex">');
    expect(done).toContain("https://www.genrank.com/ko-kr/q/places-cafes--daejeon");
  });

  it("공공데이터 하루 한도에 막히면 '찾는 중'에서 멈추지 않고 풀리는 때를 적는다", () => {
    const base = { road: "수향길 31", groups: [], outside: 0, weeks: 8, latestWeek: "2026-12-27", slug: "places-cafes--daejeon", place: "대전", category: "카페", region: "daejeon", categoryKey: "places-cafes", input: "수향길 31" };
    const h = placePage({ ...base, seat: { key: "수향길 31", records: [], complete: false, checkedAt: "", limitedUntil: Date.now() + 3600_000 } });
    expect(h).toContain("오늘 호출 한도를 다 써서");
    expect(h).not.toContain("http-equiv");
  });

  it("주소에 길·번호가 없으면 찾기 전에 예시와 함께 알려 준다", async () => {
    const r = await route(new Request("https://x.test/place?region=daejeon&category=places-cafes&addr=" + encodeURIComponent("소제동 291-3")));
    expect(r.status).toBe(400);
    expect(await r.text()).toContain("도로명 주소를 적어 주세요");
  });

  it("첫 화면 폼에서 주소 칸에 Enter를 누르면 주소 화면으로 간다", async () => {
    const r = await checkRoute(new Request("https://x.test/check?region=daejeon&category=places-cafes&addr=" + encodeURIComponent("수향길 31")));
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toContain("/place?region=daejeon");
  });
});
