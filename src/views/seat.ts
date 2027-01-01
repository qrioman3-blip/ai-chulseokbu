// 같은 자리 출석부: 한 주소를 두고 AI가 어느 이름으로 부르는지 주마다 도장으로.
// 폐업한 가게 줄에는 '지금 이 자리', 새로 연 가게 화면에는 '이 자리의 옛 가게'.
import type { LicenseRecord } from "../license.js";
import type { Seat, SeatWeek } from "../seat.js";
import { dot, esc, md, stamp, tag } from "../html.js";
import { mapActs } from "./next.js";

export const ymd = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6)}` : (s ?? "").slice(0, 10).replace(/-/g, "."));
export const count = (ws: SeatWeek[]) => ws.filter((w) => w.named).length;
/** 받침이 있으면 a, 없으면 b (한글로 끝나지 않으면 b) */
export const josa = (w: string, a: string, b: string) => {
  const c = (w ?? "").trim().slice(-1).charCodeAt(0);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? a : b;
};
/** '으로/로': 받침이 없거나 ㄹ 받침이면 '로' */
export const ro = (w: string) => {
  const c = (w ?? "").trim().slice(-1).charCodeAt(0);
  const j = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : 0;
  return j && j !== 8 ? "으로" : "로";
};
export const SVC = "휴게음식점·일반음식점·제과점처럼 이 업종의 인허가";

/** 폐업 기록만 있는 가게 줄에 붙는 한 줄: 그 주소에 지금 영업 중인 다른 가게 */
export function nowLine(seat: Seat | undefined, now: LicenseRecord[], nowWeeks?: SeatWeek[], closedOn?: string): string {
  if (!seat) return `<p class="seatln wait">같은 주소에 지금 어떤 가게가 있는지 인허가에서 찾는 중이에요.</p>`;
  const src = tag("pub", `행정안전부 지방행정 인허가 조회서비스 cond[ROAD_NM_ADDR::LIKE]=${seat.key}`);
  if (!now.length) {
    return seat.complete ? `<p class="seatln">같은 주소(${esc(seat.key)})에 영업 중인 다른 가게 기록은 없어요. ${src}</p>` : "";
  }
  const n = now[0];
  const who = nowWeeks ? [...new Set(nowWeeks.flatMap((w) => w.models))] : [];
  const ai = nowWeeks
    ? count(nowWeeks) === 0
      ? ` 이 새 이름은 AI 답에 최근 ${nowWeeks.length}주 동안 <b>한 번도 안 나왔어요</b>.`
      : ` 이 새 이름은 최근 ${nowWeeks.length}주 중 ${count(nowWeeks)}주 AI 답에 나왔어요(${esc(who.join(", "))}${nowWeeks[0]?.named && nowWeeks[0].rank ? `, 이번 주 ${nowWeeks[0].rank}번째` : ""}).`
    : "";
  // 폐업 한 달 안에 새 허가가 났으면 같은 가게가 이름만 바꿔 다시 등록했을 수도 있다 (주인이 같은지는 인허가로 알 수 없음)
  const gap = closedOn && n.licensedOn ? (Date.parse(n.licensedOn.replace(/^(\d{4})-?(\d{2})-?(\d{2}).*/, "$1-$2-$3")) - Date.parse(closedOn.replace(/^(\d{4})-?(\d{2})-?(\d{2}).*/, "$1-$2-$3"))) / 86_400_000 : NaN;
  const rename = gap >= 0 && gap <= 31 ? ` 폐업 ${gap ? `${gap}일 뒤` : "같은 날"} 허가라 같은 가게가 이름을 바꿨을 수도 있어요. 어느 쪽이든 손님이 AI가 댄 이름으로 찾으면 지금 간판과 달라요.` : "";
  return `<p class="seatln"><b>같은 자리 지금</b> ${esc(n.name)} (${esc(n.service)}, ${ymd(n.licensedOn)} 허가, 영업 중).${ai}${rename} ${src}</p>`;
}

export type SeatRow = { label: string; name: string; sub: string; weeks: SeatWeek[]; mine?: boolean };

/** 한 주소의 이름들을 8주 도장 줄로 */
export function seatStrips(rows: SeatRow[]): string {
  return rows.map((r) => `<div class="seatrow${r.mine ? " mine" : ""}"><p><b>${esc(r.name)}</b> <span class="small">${esc(r.label)} · ${esc(r.sub)}</span></p>
<div class="gstrip">${r.weeks.slice().reverse().map((w) => `<div class="gwk">${w.named ? stamp(w.rank || 1, r.name + w.week) : dot()}<small>${md(w.week)}</small></div>`).join("")}</div></div>`).join("");
}

/**
 * 새로 연(또는 이름 없는) 가게 화면: 이 주소의 옛 가게를 AI가 아직 부르는지.
 * me = 이 가게의 인허가 기록, before = 같은 주소에서 문 닫은 다른 가게, weeks = 이름마다 주별 도장.
 */
export function seatLedger(o: {
  seat?: Seat; me?: LicenseRecord; myName: string; myWeeks: SeatWeek[]; before: { r: LicenseRecord; weeks: SeatWeek[] }[];
  place: string; category: string; questionSrc: string; slug?: string;
}): string {
  if (!o.me) return "";
  // 머리에는 길 이름 + 번호 + 층만 (시·구는 위 인허가 줄에 있음)
  const k = (o.seat?.key ?? o.me.roadAddress).split(",")[0].trim().split(" ").slice(-2).join(" ");
  const u = o.me.roadAddress.includes(",") ? o.me.roadAddress.slice(o.me.roadAddress.indexOf(",") + 1).replace(/\(.*$/, "").trim() : "";
  const head = `<div class="sec" id="seat">같은 자리 출석부<span>${esc(k)}${u ? ` ${esc(u)}` : ""}</span></div>`;
  if (!o.seat) {
    return `${head}<p class="note">이 주소에 예전에 있던 가게를 인허가에서 찾는 중이에요. 주소로만 찾아서 1~3분 걸려요. 잠시 뒤 이 화면을 다시 열어 주세요.</p>`;
  }
  const src = tag("pub", `행정안전부 지방행정 인허가 조회서비스 cond[ROAD_NM_ADDR::LIKE]=${o.seat.key}`);
  if (!o.before.length) {
    return `${head}<p class="note">이 주소에서 문 닫은 다른 가게 기록은 없어요(${SVC}). AI가 이 자리를 옛 이름으로 부를 일은 없어요. ${src}</p>`;
  }
  const n = o.myWeeks.length;
  const ghost = o.before.filter((b) => count(b.weeks) > 0).sort((a, b) => count(b.weeks) - count(a.weeks))[0];
  const mine = count(o.myWeeks);
  const big = ghost
    ? `<p class="big1"><b>AI는 이 자리를 ${n}주 중 ${count(ghost.weeks)}주, 옛 가게 이름 ‘${esc(ghost.r.name)}’${ro(ghost.r.name)} 불렀어요.</b> ${esc(o.myName)}${josa(o.myName, "은", "는")} ${mine ? `${mine}주 불렸어요` : "한 번도 안 불렸어요"}. ${ghost.weeks[0]?.named ? `이번 주에도 ${esc(ghost.weeks[0].models.join(", "))}${josa(ghost.weeks[0].models.at(-1) ?? "", "이", "가")} ${ghost.weeks[0].rank ? `${ghost.weeks[0].rank}번째로 ` : ""}불렀어요.` : ""}</p>`
    : `<p class="big1"><b>이 자리의 옛 가게 이름은 최근 ${n}주 AI 답에 안 나왔어요.</b> AI가 손님을 옛 이름으로 이 주소에 보내지는 않아요.</p>`;
  const rows: SeatRow[] = [
    ...o.before.slice(0, 2).map((b) => ({ label: "옛 가게", name: b.r.name, sub: `${ymd(b.r.closedOn)} 폐업`, weeks: b.weeks })),
    { label: "지금 이 자리", name: o.myName, sub: o.me.licensedOn ? `${ymd(o.me.licensedOn)} 허가` : "영업 중", weeks: o.myWeeks, mine: true },
  ];
  // 옛 가게의 GenRank 가게 id가 있으면 지도 링크를 누른 걸 이 휴대폰이 기억했다가, 다음 측정 뒤 첫 화면에서 AI가 아직 옛 이름을 부르는지 보여 준다
  const oldId = ghost?.weeks.find((w) => w.id)?.id;
  const act = ghost
    ? `<p class="why"><b>할 일</b> 지도 앱에 남은 옛 가게를 폐업으로 알리고, 우리 가게 이름으로 같은 주소를 등록해 두면 AI가 읽는 지도 정보가 바뀌어요. 다음 측정 뒤 이 도장 두 줄에서 옛 이름이 빠지고 우리 이름이 찍히는지 보세요.</p>${mapActs(ghost.r.name, o.place, "closed", o.slug && oldId ? { slug: o.slug, id: oldId } : undefined)}
<p class="acts"><a href="https://new.smartplace.naver.com/" target="_blank" rel="noopener nofollow">네이버 스마트플레이스에 ${esc(o.myName)} 등록·수정</a><a href="https://business.google.com/" target="_blank" rel="noopener nofollow">구글 비즈니스 프로필에 ${esc(o.myName)} 등록</a></p>`
    : "";
  return `${head}${big}<div class="seatled">${seatStrips(rows)}</div>
<p class="note">${o.place} ${o.category} 질문의 최근 ${n}주 AI 답에서 이름을 찾았어요 ${tag("calc", `${o.questionSrc}: responses[].entities[].name을 인허가 이름과 맞춤`)}. 같은 주소 기록 ${src}. 도장 숫자는 그 주 그 이름을 부른 AI 중 가장 앞 순서예요.</p>${act}`;
}
