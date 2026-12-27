// 링크 미리보기 그림 (og:image, 1200×630 PNG). 카카오톡·문자로 가게 주소를 보내면 도장이 먼저 보이게.
// 글자는 화면과 같은 Wanted Sans(SIL OFL)를 TTF로 바꿔 assets/og/에 둔다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { ImageResponse } from "@vercel/og";
import { MODELS } from "./config.js";

type El = { type: string; props: { style?: Record<string, unknown>; children?: unknown } };
const h = (type: string, style: Record<string, unknown>, ...children: unknown[]): El =>
  ({ type, props: { style: { display: "flex", ...style }, children: children.length === 1 ? children[0] : children } });

const C = { paper: "#FBFBF9", ink: "#17202D", ink2: "#4E5A6B", ink3: "#6B7684", rule: "#D7DFE8", red: "#C9362A", cream: "#F4F1EA" };

let fonts: { name: string; data: Buffer; weight: 700 | 900; style: "normal" }[] | undefined;
function loadFonts() {
  if (fonts) return fonts;
  const dir = path.join(process.cwd(), "assets/og");
  fonts = [
    { name: "WS", data: readFileSync(path.join(dir, "WantedSans-Bold.ttf")), weight: 700, style: "normal" },
    { name: "WS", data: readFileSync(path.join(dir, "WantedSans-Black.ttf")), weight: 900, style: "normal" },
  ];
  return fonts;
}

/** 긴 가게 이름은 줄임표로 (그림 한 줄에 들어가게) */
export function clip(s: string, n: number): string {
  const xs = [...s];
  return xs.length > n ? xs.slice(0, n - 1).join("") + "…" : s;
}

// satori는 padding을 width 밖에 더하므로 바깥 1200×630 안에 여백 상자를 따로 둔다
const frame = (...children: unknown[]) => h("div", { width: 1200, height: 630, background: C.paper, fontFamily: "WS", color: C.ink },
  h("div", { flexDirection: "column", position: "absolute", left: 64, top: 52, width: 1072, height: 526 }, ...children));

const top = (right: string) => h("div", { justifyContent: "space-between", alignItems: "center", width: "100%" },
  h("div", { alignItems: "center", fontSize: 32, fontWeight: 900 },
    h("div", { width: 50, height: 50, border: `4px solid ${C.red}`, borderRadius: 8, color: C.red, fontSize: 22, alignItems: "center", justifyContent: "center", marginRight: 14 }, "AI"),
    "AI 출석부"),
  h("div", { fontSize: 24, color: C.ink3, fontWeight: 700 }, right));

/** 도장 하나: 부른 AI는 빨간 순서 도장, 안 부른 AI는 회색 점, 이름 안 대는 AI는 빗금 대신 옅은 원 */
const stampCell = (label: string, s: { state: "named" | "not" | "off"; rank?: number }) => h("div", { flexDirection: "column", alignItems: "center", width: 160 },
  s.state === "named"
    ? h("div", { width: 104, height: 104, borderRadius: 52, border: `6px solid ${C.red}`, color: C.red, fontSize: 50, fontWeight: 900, alignItems: "center", justifyContent: "center", background: (s.rank ?? 9) <= 3 ? "#FBE9E6" : C.paper }, String(s.rank))
    : s.state === "not"
      ? h("div", { width: 104, height: 104, alignItems: "center", justifyContent: "center" }, h("div", { width: 26, height: 26, borderRadius: 13, background: C.rule }))
      : h("div", { width: 104, height: 104, borderRadius: 52, border: `3px dashed ${C.rule}` }),
  h("div", { marginTop: 12, fontSize: 24, fontWeight: 700, color: s.state === "named" ? C.ink : C.ink3 }, label));

/** 이름 길이에 맞춰 글자 크기를 줄인다 (영문 이름은 한글보다 좁아서 조금 더 받는다) */
export function nameSize(name: string): number {
  const n = [...name].reduce((a, ch) => a + (/[\u3131-\uD7A3]/.test(ch) ? 1 : 0.6), 0);
  return n <= 14 ? 72 : n <= 18 ? 58 : 46;
}

export type ShopOg = {
  name: string; place: string; week: string; named: number; denominator: number; rank?: number;
  stamps: { modelId: string; state: "named" | "not" | "off"; rank?: number }[];
};

export function shopOg(o: ShopOg): El {
  const short = (id: string) => MODELS.find((m) => m.id === id)?.short ?? id;
  return frame(
    top(`${o.week} 측정 · 출처: GenRank.com`),
    h("div", { marginTop: 40, fontSize: 30, fontWeight: 700, color: C.ink2 }, o.place),
    h("div", { marginTop: 4, fontSize: nameSize(o.name), fontWeight: 900, letterSpacing: -2, height: 92, alignItems: "center" }, clip(o.name, 26)),
    h("div", { marginTop: 36, justifyContent: "space-between", width: "100%" }, ...o.stamps.map((s) => stampCell(short(s.modelId), s))),
    h("div", { marginTop: "auto", alignItems: "baseline", fontSize: 38, fontWeight: 900 },
      `가게 이름을 대는 AI ${o.denominator}개 중 `,
      h("span", { color: C.red, fontSize: 52, marginLeft: 12 }, `${o.named}개`),
      "가 불렀어요",
      o.rank ? h("span", { marginLeft: 20, fontSize: 28, color: C.ink3, fontWeight: 700 }, `· GenRank ${o.rank}위`) : ""),
  );
}

export type FactOg = { place: string; category: string; week: string; total: number; open: number; unknown: number; bad: { label: string; n: number }[] };

export function factOg(o: FactOg): El {
  const head = o.total ? `${o.total}곳 중 ${o.open}곳 영업 중` : "확인하는 중";
  return frame(
    top(`${o.week} 측정 · 출처: GenRank.com, 행정안전부`),
    h("div", { marginTop: 36, fontSize: 34, fontWeight: 700, color: C.ink2 }, "AI가 추천한"),
    h("div", { flexDirection: "column", fontSize: 64, fontWeight: 900, letterSpacing: -2, lineHeight: 1.18 },
      h("div", {}, `${clip(`${o.place} ${o.category}`, 17)},`), h("div", {}, "실제로 문을 열었을까?")),
    h("div", { marginTop: 28, fontSize: 46, fontWeight: 900, color: C.ink }, head),
    h("div", { marginTop: 18, flexWrap: "wrap" },
      ...o.bad.filter((b) => b.n > 0).slice(0, 4).map((b) => h("div", { marginRight: 14, marginBottom: 10, padding: "8px 18px", borderRadius: 8, border: `3px solid ${C.red}`, color: C.red, fontSize: 30, fontWeight: 900 }, `${b.label} ${b.n}곳`)),
      ...(o.unknown ? [h("div", { padding: "8px 18px", borderRadius: 8, background: C.cream, color: C.ink2, fontSize: 30, fontWeight: 700 }, `확인 중 ${o.unknown}곳`)] : [])),
    h("div", { marginTop: "auto", fontSize: 26, color: C.ink3, fontWeight: 700 }, "AI 답에 나온 가게를 정부 인허가 자료와 맞춰 봤어요"),
  );
}

export type GhostsOg = {
  label: string; week: string; regions: number; checked: number; closed: number; called: number;
  top: { name: string; place: string; days: number; named: number; measured: number }[];
  /** 같은 자리: 폐업한 곳 중 같은 주소에 다른 가게가 영업 중인 곳 수와, 옛 이름·지금 이름을 AI가 부른 주 */
  taken?: number;
  seats?: { old: string; now: string; place: string; oldWeeks: number; nowWeeks: number; measured: number }[];
};

/** 12개 지역 모아 보기 그림: 폐업 기록 뒤에도 AI가 부른 곳 수와, 가장 오래 부른 곳 셋 */
export function ghostsOg(o: GhostsOg): El {
  return frame(
    top(`${o.week} 측정 · 출처: GenRank.com, 행정안전부`),
    h("div", { marginTop: 34, flexDirection: "column", fontSize: 60, fontWeight: 900, letterSpacing: -2, lineHeight: 1.16 },
      h("div", {}, `AI가 아직 부르는`), h("div", {}, `문 닫은 ${clip(o.label, 8)}`)),
    h("div", { marginTop: 18, alignItems: "baseline", fontSize: 34, fontWeight: 700, color: C.ink2 },
      `${o.regions}개 지역, 맞춰 본 ${o.checked}곳 중 `,
      h("span", { color: C.red, fontSize: 46, fontWeight: 900, marginLeft: 10 }, `${o.called}곳`),
      "이 폐업 뒤에도 AI 답에"),
    o.seats?.length ? h("div", { marginTop: 8, fontSize: 30, fontWeight: 700, color: C.ink2 }, `그중 ${o.taken}곳은 그 자리에 지금 다른 이름 가게가 영업 중`) : "",
    o.seats?.length ? h("div", { marginTop: "auto", flexDirection: "column", width: "100%" },
      ...o.seats.slice(0, 3).map((t) => h("div", { alignItems: "center", justifyContent: "space-between", width: "100%", borderTop: `2px solid ${C.rule}`, padding: "11px 0" },
        h("div", { alignItems: "baseline", fontSize: 30, fontWeight: 900 }, clip(t.old, 8), h("span", { margin: "0 10px", color: C.ink3, fontWeight: 700 }, "자리엔 지금"), clip(t.now, 9)),
        h("div", { alignItems: "baseline", fontSize: 26, fontWeight: 700, color: C.ink2 },
          "AI는 옛 이름 ", h("span", { color: C.red, fontWeight: 900, margin: "0 8px" }, `${t.oldWeeks}주`), ` 지금 이름 ${t.nowWeeks}주`)))) :
    h("div", { marginTop: "auto", flexDirection: "column", width: "100%" },
      ...o.top.slice(0, 3).map((t) => h("div", { alignItems: "center", justifyContent: "space-between", width: "100%", borderTop: `2px solid ${C.rule}`, padding: "12px 0" },
        h("div", { alignItems: "baseline", fontSize: 34, fontWeight: 900 }, clip(t.name, 12), h("span", { marginLeft: 14, fontSize: 24, color: C.ink3, fontWeight: 700 }, t.place)),
        h("div", { alignItems: "baseline", fontSize: 28, fontWeight: 700, color: C.ink2 },
          `폐업 ${t.days.toLocaleString("ko-KR")}일 뒤에도 `,
          h("span", { color: C.red, fontWeight: 900, marginLeft: 8 }, `${t.measured}주 중 ${t.named}주`))))),
  );
}

export function homeOg(o: { week?: string; stamps?: ShopOg["stamps"]; name?: string }): El {
  const short = (id: string) => MODELS.find((m) => m.id === id)?.short ?? id;
  return frame(
    top(`${o.week ? o.week + " 측정 · " : ""}출처: GenRank.com`),
    h("div", { marginTop: 44, flexDirection: "column", fontSize: 76, fontWeight: 900, letterSpacing: -2, lineHeight: 1.15 },
      h("div", {}, "문 닫은 가게,"), h("div", {}, "AI는 아직 부르고 있을까?")),
    o.stamps ? h("div", { marginTop: "auto", justifyContent: "space-between", width: "100%" }, ...o.stamps.map((s) => stampCell(short(s.modelId), s))) : "",
    o.name ? h("div", { marginTop: 14, fontSize: 24, color: C.ink3, fontWeight: 700 }, `예) ${o.name}, 이번 주 AI별 출석 도장 · 가게마다 인허가와 맞춰 봐요`) : "",
  );
}

export function png(el: El, cache: string): Response {
  // satori가 받는 모양(React 요소와 같은 type/props)이라 타입만 맞춘다
  return new ImageResponse(el as unknown as ConstructorParameters<typeof ImageResponse>[0], {
    width: 1200, height: 630, fonts: loadFonts(),
    headers: { "cache-control": cache },
  });
}
