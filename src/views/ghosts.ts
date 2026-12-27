// 전국 모아 보기: 여러 지역에서 같은 업종 질문의 사실 확인을 모아, 폐업 기록만 있는데 AI가 부른 가게를 한 화면에.
// 지역 하나씩 보면 한두 곳이지만, 모으면 "AI가 문 닫은 가게를 몇 년째 부르는지"가 보인다.
import type { FactCheck, FactRow } from "../factcheck.js";
import type { Results } from "../genrank.js";
import type { Ghost } from "../ghost.js";
import { addDays, esc, grA, grUrl, layout, md, mdKo, tag } from "../html.js";
import { detail, ghostBlock, kstTime, who } from "./facts.js";
import { mapActs } from "./next.js";
import { josa, nowLine } from "./seat.js";
import type { RowSeat } from "../routes.js";

export type GhostRegion = { slug: string; regionSlug: string; place: string; latest?: Results; fc?: FactCheck; ghosts: Map<string, Ghost>; seats?: Map<string, RowSeat> };
export type GhostItem = { r: FactRow; region: GhostRegion; g?: Ghost };

const short = (place: string) => place.replace(/^서울특별시 /, "서울 ").replace(/(광역시|특별자치도|특별자치시|특별시)$/, "");

/** 폐업 뒤에도 부른 곳 먼저(부른 주가 많은 순, 같으면 폐업이 오래된 순), 그다음 나머지 폐업 기록 */
export function ghostItems(regions: GhostRegion[]): GhostItem[] {
  const seen = new Set<string>();
  const out: GhostItem[] = [];
  for (const g of regions) for (const r of g.fc?.rows ?? []) {
    if (r.status !== "closed" || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ r, region: g, g: g.ghosts.get(r.id) });
  }
  return out.sort((a, b) => (b.g ? 1 : 0) - (a.g ? 1 : 0) || (b.g?.named ?? 0) - (a.g?.named ?? 0) || (b.g?.days ?? 0) - (a.g?.days ?? 0)
    || (a.r.record?.closedOn ?? "").localeCompare(b.r.record?.closedOn ?? ""));
}

export function ghostTotals(regions: GhostRegion[]) {
  const done = regions.filter((g) => g.fc);
  const rows = done.flatMap((g) => g.fc!.rows);
  const items = ghostItems(regions);
  return {
    regions: regions.length, done: done.length,
    checked: rows.filter((r) => r.status !== "unknown").length,
    unknown: rows.filter((r) => r.status === "unknown").length,
    open: rows.filter((r) => r.status === "open").length,
    closed: items.length,
    ghosts: items.filter((x) => x.g).length,
    oldest: items.filter((x) => x.g).sort((a, b) => b.g!.days - a.g!.days)[0],
    week: regions.map((g) => g.latest?.week_start).filter(Boolean).sort().pop() as string | undefined,
    ...seatTotals(items),
  };
}

/** 같은 자리: 폐업한 곳 중 주소로 지금 가게까지 찾은 곳, 그 자리에 다른 가게가 영업 중인 곳, 그 새 이름을 AI가 안 부른 곳 */
export function seatTotals(items: GhostItem[]) {
  const withSeat = items.map((x) => ({ x, s: x.region.seats?.get(x.r.id) })).filter((y) => y.s?.seat?.complete);
  const taken = withSeat.filter((y) => y.s!.now.length);
  const unnamed = taken.filter((y) => y.s!.nowWeeks && y.s!.nowWeeks.every((w) => !w.named));
  // 옛 이름이 폐업 뒤에도 가장 많이 불린 자리
  const best = taken.filter((y) => y.x.g).sort((a, b) => b.x.g!.named - a.x.g!.named || b.x.g!.days - a.x.g!.days)[0];
  return { seatChecked: withSeat.length, seatTaken: taken.length, seatUnnamed: unnamed.length, seatBest: best && { item: best.x, now: best.s!.now[0] } };
}

export function ghostsPage(o: { categoryKey: string; label: string; regions: GhostRegion[] }): string {
  const t = ghostTotals(o.regions);
  const items = ghostItems(o.regions);
  const week = t.week;
  const path = `/ghosts/${o.categoryKey}`;
  const slugOf = (g: GhostRegion, id: string) => g.latest?.entities?.find((e) => e.id === id)?.slug
    ?? g.latest?.responses.flatMap((x) => x.entities).find((e) => e.id === id)?.slug;
  const item = (x: GhostItem) => {
    const s = slugOf(x.region, x.r.id);
    const src = x.region.latest ? `/questions/${x.region.latest.question.slug}/results?week=${x.region.latest.week_start}` : "";
    return `<li><div class="fh"><b>${grA(s ? grUrl.entity(s) : undefined, esc(x.r.name))}</b><span class="fs closed">폐업 기록만</span></div>
<p><a href="/q/${esc(x.region.slug)}">${esc(short(x.region.place))} ${esc(o.label)}</a> 질문, ${who(x.r)}</p><p>${detail(x.r, x.region.place)}</p>${x.g ? ghostBlock(x.g, x.r.id, src) : ""}${x.region.seats?.has(x.r.id) ? nowLine(x.region.seats.get(x.r.id)!.seat, x.region.seats.get(x.r.id)!.now, x.region.seats.get(x.r.id)!.nowWeeks, x.r.record?.closedOn) : ""}${mapActs(x.r.name, x.region.place, "closed", { slug: x.region.slug, id: x.r.id })}</li>`;
  };
  const regionRows = o.regions.map((g) => {
    const q = g.latest ? grUrl.question(g.latest.question.slug) : undefined;
    const name = `<a href="/q/${esc(g.slug)}">${esc(short(g.place))}</a>`;
    if (!g.fc) return `<tr><td class="n">${name}</td><td colspan="4">확인하는 중</td><td>${grA(q, "답 원문")}</td></tr>`;
    const f = g.fc.totals;
    return `<tr><td class="n">${name}</td><td>${g.fc.rows.length}</td><td>${f.open}</td><td${f.closed ? ' class="bad"' : ""}>${f.closed || ""}</td><td>${g.fc.rows.length - f.open - f.closed || ""}</td><td>${grA(q, "답 원문")}</td></tr>`;
  }).join("");
  const head = t.done
    ? `<p class="big1"><b>맞춰 본 ${t.checked}곳 중 ${t.closed}곳 폐업 기록만</b>${t.ghosts ? `그중 ${t.ghosts}곳은 폐업 기록 뒤 최근 8주에도 AI 답에 나왔어요.${t.oldest ? ` 폐업이 가장 오래된 곳은 ${esc(t.oldest.r.name)}(${esc(short(t.oldest.region.place))}), 폐업 기록 ${t.oldest.g!.days.toLocaleString("ko-KR")}일 뒤에도 불렸어요.` : ""}` : "아직 폐업 뒤에도 불린 곳은 없어요."}${t.seatTaken ? ` <b class="seatsum">주소로 지금 그 자리까지 찾은 ${t.seatChecked}곳 중 ${t.seatTaken}곳은 같은 자리에서 지금 다른 이름의 가게가 영업 중이에요.</b>${t.seatUnnamed ? t.seatUnnamed === t.seatTaken ? " 그 지금 이름은 모두 최근 8주 AI 답에 한 번도 안 나왔어요." : ` 그중 ${t.seatUnnamed}곳은 지금 이름이 최근 8주 AI 답에 한 번도 안 나왔어요.` : ""}${t.seatBest ? ` 예를 들어 ${esc(t.seatBest.item.r.name)} 자리엔 ${esc(t.seatBest.now.name)}${josa(t.seatBest.now.name, "이", "가")} 영업 중인데, AI는 폐업 뒤 ${t.seatBest.item.g!.named}주를 옛 이름으로 불렀어요.` : ""}` : ""}${t.done < t.regions ? ` ${t.regions - t.done}개 지역은 아직 확인 중이에요.` : ""}${t.unknown ? ` 공공데이터 하루 한도나 끊김으로 아직 못 맞춘 ${t.unknown}곳은 '그 밖'에 두고 다음에 다시 맞춰요.` : ""} ${tag("calc", "지역마다 사실 확인 결과(행정안전부 인허가)를 더한 값, 같은 가게는 한 번만")}</p>`
    : `<p class="big1"><b>${t.regions}개 지역 확인 중</b>공공데이터포털이 느려서 지역마다 2~4분 걸려요. 잠시 뒤 다시 열어 주세요.</p>`;
  const share = `AI가 아직 부르는 문 닫은 ${o.label}: ${t.regions}개 지역 맞춰 본 ${t.checked}곳 중 ${t.closed}곳 폐업 기록만${t.ghosts ? `, ${t.ghosts}곳은 폐업 뒤에도 AI 답에` : ""} (AI 출석부)`;
  const cal = `/cal.ics?path=${encodeURIComponent(path)}&name=${encodeURIComponent(`전국 ${o.label}`)}`;
  const body = `<div class="cols"><section class="col">
<h1>AI가 아직 부르는<br>문 닫은 ${esc(o.label)}</h1>
<p class="lead">손님이 “○○ ${esc(o.label)} 추천해 줘”라고 물었을 때 AI 6개가 ${week ? md(week) : "이번 주"}에 댄 가게를 ${t.regions}개 지역에서 모아 정부 인허가 자료와 맞췄어요. 인허가에 같은 이름으로 폐업 기록만 있는데 AI가 부른 곳을, 폐업 뒤에도 많이 불린 순서로 모았어요.</p>
<div class="sec">${t.regions}개 지역 모아 보기<span>${week ? `${md(week)} 측정` : ""}</span></div>
${head}
${items.length ? `<ul class="flist">${items.map(item).join("")}</ul>
<div class="why"><b>손님이면</b> 가기 전에 지도에서 한 번 더 보고, 문을 닫았으면 지도에 알려 주세요. <b>사장님이면</b> 이 자리는 AI가 대신 부른 빈자리예요. 우리 동네 질문을 열어 우리 가게 출석부로 이어 가요. ${tag("rule", "출석부 해석: 인허가 확인 결과로 낸 말")}</div>` : ""}
<div class="sec">다음 주에 다시 볼 이유${week ? `<span>다음 측정 ${md(addDays(week, 7))}</span>` : ""}</div>
<p class="big2"><b>문 닫은 ${esc(o.label)}, 다음 주에도 AI가 부를까?</b>도장 줄은 매주 한 칸씩 늘어요. 지도에 폐업을 알린 곳이 AI 답에서 빠지는지, 새로 불리는 문 닫은 곳이 생기는지 여기서 이어서 봐요.${week ? ` 다음 측정은 ${mdKo(addDays(week, 7))}이에요.` : ""}</p>
<div class="again2"><a class="btn ghost" href="${esc(cal)}">캘린더에 일요일 9시 알림</a><button class="btn ghost" type="button" data-share data-text="${esc(share)}">이 결과 보내기</button></div>
</section><section class="col">
<div class="sec">지역별<span>AI가 댄 곳, 인허가 확인</span></div>
<div class="scroll"><table class="t1 fct"><tr><th>지역</th><th>댄 곳</th><th>영업 중</th><th>폐업만</th><th>그 밖</th><th>GenRank</th></tr>${regionRows}</table></div>
<p class="note">'그 밖'은 인허가 이름이 조금 다르거나(지점, 띄어쓰기), 인허가 자료에 없거나, 빵집처럼 다른 인허가일 수 있거나, 아직 확인 못 한 곳이에요. 지역 이름을 누르면 그 질문의 사실 확인 화면, '답 원문'은 GenRank.com 질문 페이지예요. ${tag("raw", "/questions/{업종--지역}/results: responses[].entities[]")} ${o.regions.filter((g) => g.fc).map((g) => g.fc!.checkedAt).sort().pop() ? `마지막 확인 ${kstTime(o.regions.filter((g) => g.fc).map((g) => g.fc!.checkedAt).sort().pop()!)}.` : ""}</p>
<p class="note">같은 이름으로 폐업 기록만 있다는 뜻이에요. 주인이 바뀌어 다른 이름으로 새로 등록했을 수도 있어서, '문을 닫았다'고 단정하지 않고 지도에서 한 번 더 보라고 적어요. 서울은 GenRank가 구별로 물어서 강남, 마포, 종로, 성동 네 구를 모았어요.</p>
</section></div>`;
  return layout({
    sources: o.regions.filter((g) => g.latest).slice(0, 1).map((g) => ({ href: grUrl.category(o.categoryKey, g.regionSlug), label: "업종 순위 페이지" })),
    canonical: path,
    ogImage: `/og/ghosts/${o.categoryKey}.png?w=${week ?? ""}&c=${t.checked}-${t.ghosts}-${t.seatTaken}`,
    title: `AI가 아직 부르는 문 닫은 ${o.label}, ${t.regions}개 지역 | AI 출석부`,
    description: `${t.regions}개 지역에서 AI 6개가 이번 주 추천한 ${o.label}를 정부 인허가 자료와 맞춰, 폐업 기록만 있는데 AI가 부른 곳과 폐업 뒤 몇 주째 부르는지 모았어요. GenRank.com 데이터.`,
    week,
    body,
  });
}
