// 주소로 찾기: 가게 이름 대신 도로명 주소를 넣으면, 그 건물 번호에서 문 닫은 옛 가게와 지금 가게를
// 인허가에서 모두 찾아 AI가 주마다 어느 이름으로 불렀는지 도장 줄로 보여 준다.
// 새로 연 가게 사장님이 "AI가 우리 자리를 아직 옛 이름으로 부르나"를 가게 이름 없이 확인하는 화면.
import { esc, grA, grUrl, layout, md, tag } from "../html.js";
import type { PlaceData, PlaceGroup } from "../service.js";
import { mapActs } from "./next.js";
import { SVC, count, josa, ro, seatStrips, ymd, type SeatRow } from "./seat.js";

export type PlaceView = PlaceData & { slug: string; place: string; category: string; region: string; categoryKey: string; input: string };

const unit = (addr: string) => (addr.includes(",") ? addr.slice(addr.indexOf(",") + 1).replace(/\(.*$/, "").trim() : "");

/** 한 주소(길·번호까지)의 옛 가게·지금 가게 도장 줄과 할 일 */
export function placeBlock(g: PlaceGroup, o: { place: string; category: string; slug: string; weeks: number; questionSrc: string }): string {
  const head = `<div class="sec">${esc(g.key.split(" ").slice(-2).join(" "))}<span>${esc(g.key.split(" ").slice(0, -2).join(" "))}</span></div>`;
  const src = tag("pub", `행정안전부 지방행정 인허가 조회서비스 cond[ROAD_NM_ADDR::LIKE]=${g.key.split(" ").slice(-2).join(" ")}`);
  const ghost = g.closed.filter((c) => count(c.weeks) > 0).sort((a, b) => count(b.weeks) - count(a.weeks))[0];
  const now = g.open[0];
  const nowN = now ? count(now.weeks) : 0;
  let big: string;
  if (!g.closed.length) {
    big = `<p class="big1"><b>이 주소에서 문 닫은 ${esc(o.category)} 인허가 기록은 없어요.</b> AI가 이 자리를 옛 이름으로 부를 일은 없어요.${now ? ` 지금 ${esc(now.r.name)}${josa(now.r.name, "은", "는")} 최근 ${o.weeks}주 중 ${nowN}주 불렸어요.` : ""}</p>`;
  } else if (ghost) {
    const w0 = ghost.weeks[0];
    big = `<p class="big1"><b>AI는 이 자리를 ${o.weeks}주 중 ${count(ghost.weeks)}주, 문 닫은 ‘${esc(ghost.r.name)}’${ro(ghost.r.name)} 불렀어요.</b> ${ymd(ghost.r.closedOn)} 폐업 기록이에요.${now ? ` 지금 이 자리 ${esc(now.r.name)}${josa(now.r.name, "은", "는")} ${nowN ? `${nowN}주 불렸어요` : "한 번도 안 불렸어요"}.` : ""}${w0?.named ? ` 이번 주에도 ${esc(w0.models.join(", "))}${josa(w0.models.at(-1) ?? "", "이", "가")} ${w0.rank ? `${w0.rank}번째로 ` : ""}불렀어요.` : ""}</p>`;
  } else {
    big = `<p class="big1"><b>이 자리의 옛 가게 이름 ${g.closed.length}개는 최근 ${o.weeks}주 AI 답에 안 나왔어요.</b> AI가 손님을 옛 이름으로 이 주소에 보내지는 않아요.${now ? ` 지금 ${esc(now.r.name)}${josa(now.r.name, "은", "는")} ${nowN ? `${nowN}주 불렸어요` : "한 번도 안 불렸어요"}.` : ""}</p>`;
  }
  // 폐업 한 달 안에 같은 자리 새 허가면 같은 가게가 이름만 바꿨을 수도 있다 (주인이 같은지는 인허가로 알 수 없음)
  const last = g.closed[0];
  const day = (x: string) => Date.parse((x ?? "").replace(/^(\d{4})-?(\d{2})-?(\d{2}).*/, "$1-$2-$3"));
  const gap = now && last ? (day(now.r.licensedOn) - day(last.r.closedOn)) / 86_400_000 : NaN;
  if (gap >= 0 && gap <= 31) big += `<p class="note">‘${esc(last.r.name)}’ 폐업 ${gap ? `${gap}일 뒤` : "같은 날"} ${esc(now!.r.name)} 허가가 나서, 같은 가게가 이름만 바꿨을 수도 있어요. 어느 쪽이든 AI가 옛 이름을 대면 손님은 지금 간판과 다른 이름으로 찾아요.</p>`;
  const rows: SeatRow[] = [
    ...g.closed.map((c) => ({ label: "문 닫음", name: c.r.name, sub: `${ymd(c.r.closedOn)} 폐업${unit(c.r.roadAddress) ? ` · ${unit(c.r.roadAddress)}` : ""}`, weeks: c.weeks })),
    ...g.open.map((c) => ({ label: "지금 영업 중", name: c.r.name, sub: `${c.r.licensedOn ? `${ymd(c.r.licensedOn)} 허가` : "영업 중"}${unit(c.r.roadAddress) ? ` · ${unit(c.r.roadAddress)}` : ""}`, weeks: c.weeks, mine: true })),
  ];
  const oldId = ghost?.weeks.find((w) => w.id)?.id;
  const act = ghost
    ? `<p class="why"><b>할 일</b> 지도 앱에 남은 ‘${esc(ghost.r.name)}’${josa(ghost.r.name, "을", "를")} 폐업으로 알리고${now ? `, ${esc(now.r.name)} 정보를 같은 주소로 채워 두면` : "면"} AI가 읽는 지도 정보가 바뀌어요. 다음 측정 뒤 이 화면을 다시 열어 옛 이름 도장이 빠지는지 보세요.</p>${mapActs(ghost.r.name, o.place, "closed", oldId ? { slug: o.slug, id: oldId } : undefined)}${now ? `<p class="acts"><a href="https://new.smartplace.naver.com/" target="_blank" rel="noopener nofollow">네이버 스마트플레이스에 ${esc(now.r.name)} 등록·수정</a><a href="https://business.google.com/" target="_blank" rel="noopener nofollow">구글 비즈니스 프로필에 ${esc(now.r.name)} 등록</a></p>` : ""}`
    : "";
  return `${head}${big}<div class="seatled">${seatStrips(rows)}</div>
<p class="note">같은 건물 번호의 ${SVC} 기록 ${src}. 이름마다 ${esc(o.place)} ${esc(o.category)} 질문의 최근 ${o.weeks}주 AI 답에서 찾았어요 ${tag("calc", `${o.questionSrc}: responses[].entities[].name을 인허가 이름과 맞춤`)}. 도장 숫자는 그 주 그 이름을 부른 AI 중 가장 앞 순서예요.</p>${act}`;
}

/** 다시 찾기 칸 (지역·업종은 그대로) */
function againForm(v: PlaceView): string {
  return `<form class="find" action="/place" method="get" autocomplete="off"><input type="hidden" name="region" value="${esc(v.region)}"><input type="hidden" name="category" value="${esc(v.categoryKey)}">
<div class="field"><label for="p-addr">다른 도로명 주소</label><input id="p-addr" name="addr" required minlength="4" maxlength="80" value="${esc(v.input)}" placeholder="예) 대종로 480"></div>
<button class="btn ghost" type="submit">이 자리 다시 보기</button></form>`;
}

export function placePage(v: PlaceView): string {
  const grQ = grUrl.question(v.slug);
  const questionSrc = `GET /api/v2/questions/${v.slug}/results`;
  const limited = !v.seat?.complete && v.seat?.limitedUntil && v.seat.limitedUntil > Date.now() ? v.seat.limitedUntil : undefined;
  const pending = !v.seat?.complete && !limited;
  const until = limited ? new Date(limited).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  let main: string;
  if (limited && !v.groups.length) {
    main = `<p class="big1"><b>공공데이터포털 인허가 조회의 오늘 호출 한도를 다 써서 지금은 주소로 찾지 못해요.</b> 한도는 ${esc(until)}에 풀려요. 그 뒤에 이 화면을 다시 열어 주세요. 없다고 하지는 않아요.</p>`;
  } else if (!v.seat) {
    main = `<p class="big1"><b>인허가에서 ‘${esc(v.road)}’ 주소를 찾는 중이에요.</b> 주소로만 찾아서 1분쯤 걸려요. 이 화면은 20초마다 저절로 다시 열려요.</p>`;
  } else if (!v.groups.length) {
    main = `<p class="big1"><b>${esc(v.place)} ${esc(v.category)} 인허가에서 ‘${esc(v.road)}’ 주소를 못 찾았어요.</b>${v.outside ? ` 다른 지역에 같은 길·번호가 ${v.outside}건 있어요.` : ""} 길 이름과 건물 번호가 도로명 주소와 같은지 봐 주세요. 예) 대종로 480, 대흥로121번길 5</p>${pending ? `<p class="note">공공데이터포털 일부가 아직 답하지 않아 20초 뒤 다시 찾아요.</p>` : ""}`;
  } else {
    main = v.groups.map((g) => placeBlock(g, { place: v.place, category: v.category, slug: v.slug, weeks: v.weeks, questionSrc })).join("")
      + (pending ? `<p class="note">공공데이터포털 일부가 아직 답하지 않아 더 찾는 중이에요. 20초마다 다시 열려요.</p>` : "")
      + (limited ? `<p class="note">일부 인허가 종류는 오늘 호출 한도를 다 써서 ${esc(until)}에 풀리면 더 찾아요.</p>` : "");
  }
  const body = `<div class="cols"><section class="col">
<h1>이 자리, AI는 아직<br>옛 가게 이름으로 부를까?</h1>
<p class="lead">가게 이름 대신 <b>주소</b>로 찾아요. ${esc(v.place)} ${esc(v.category)} 인허가에서 ‘${esc(v.road)}’의 문 닫은 가게와 지금 가게를 모두 찾고, 손님이 <b>“${grA(grQ, esc(v.question ?? `${v.place} ${v.category} 추천해 줘`), "gr q")}”</b>라고 물었을 때 AI 6개가 최근 ${v.weeks}주 어느 이름을 불렀는지 도장으로 보여 줘요.</p>
${main}
${againForm(v)}
</section><section class="col">
<div class="sec">이렇게 찾아요</div>
<p class="note">1. 적은 주소에서 길 이름과 건물 번호만 떼어(시·구는 사람마다 줄여 적어서 빼요) 행정안전부 인허가(${esc(SVC.replace(/처럼.*$/, ""))})를 찾아요.<br>
2. 그중 ${esc(v.place)} 주소만 남기고, 주소가 길·번호까지 똑같은 것끼리 묶어요. 같은 건물의 다른 층·호도 같이 나와서 층·호를 이름 옆에 적어요.<br>
3. 이름마다 ${grA(grQ, "GenRank.com 질문")} 최근 ${v.weeks}주 AI 6개 답에서 찾아, 그 주 부른 AI가 있으면 도장을 찍어요. 인허가 이름과 간판 이름이 다르면 못 찾을 수 있어요.</p>
<p class="note"><a href="/q/${esc(v.slug)}">이번 주 ${esc(v.place)} ${esc(v.category)} AI 추천 사실 확인</a> · <a href="/">처음으로</a></p>
</section></div>`;
  return layout({
    title: `${v.road} 같은 자리 출석부 | AI 출석부`,
    description: `${v.place} ${v.road}의 문 닫은 옛 가게와 지금 가게를 AI 6개가 최근 ${v.weeks}주 어느 이름으로 불렀는지 인허가 자료와 GenRank.com 답으로 보여 줘요.`,
    week: v.latestWeek,
    body,
    noindex: true,
    refresh: pending ? 20 : undefined,
    sources: [{ href: grQ, label: "질문 페이지" }],
  });
}
