// AI 추천 사실 확인 화면: 이번 주 AI들이 댄 가게가 인허가 자료에서 영업 중인지
import { MODELS, modelLabel } from "../config.js";
import { dot, esc, grA, grUrl, layout, md, mdKo, stamp, tag } from "../html.js";
import { ghostLine, type Ghost } from "../ghost.js";
import type { Results } from "../genrank.js";
import { FACT_LABEL, namedThisWeek, type FactCheck, type FactRow, type FactStatus } from "../factcheck.js";
import { mapActs, nextBlock } from "./next.js";
import { nowLine } from "./seat.js";
import type { RowSeat } from "../routes.js";

const PROBLEM: FactStatus[] = ["closed", "elsewhere", "none"];

/** "2026-12-21T03:30:00Z" → "12/21 12:30" (한국 시간) */
export function kstTime(iso: string): string {
  const d = new Date(Date.parse(iso) + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

const ymd = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6)}` : s.slice(0, 10).replace(/-/g, "."));

export function who(r: FactRow): string {
  return r.models.slice().sort((a, b) => a.rank - b.rank).map((m) => `${esc(modelLabel(m.id))} ${m.rank}번째`).join(", ");
}

export function detail(r: FactRow, place: string): string {
  const rec = r.record;
  switch (r.status) {
    case "closed":
      return `${place}에는 같은 이름으로 <b>폐업 기록만</b> 있어요: ${esc(rec?.name ?? "")}, ${esc(rec?.address ?? "")}${rec?.closedOn ? `, ${ymd(rec.closedOn)} 폐업` : ""}.`;
    case "elsewhere":
      return `${place} 인허가에는 이 이름이 없고, 같은 이름은 <b>${esc(r.where ?? "")}</b>에 있어요 (${esc(rec?.status ?? "")}). 인허가와 다른 이름을 쓰는 곳일 수 있어서 ${place}에 없다고는 하지 않아요.`;
    case "none":
      return `인허가 자료에서 이 이름을 못 찾았어요. 다른 이름으로 등록됐거나, 인허가가 따로 없는 곳일 수 있어요.`;
    case "similar":
      if (r.byArea === "") return `지점까지 같은 이름은 없고, 같은 상호 <b>${esc(rec?.name ?? "")}</b>${r.sameName && r.sameName > 1 ? ` 등 ${r.sameName}곳` : ""}이 ${place}에서 영업 중이에요(${esc(rec?.address ?? "")}). 이 지점인지는 이름과 주소만으로 알 수 없어요.`;
      return `이름이 조금 다른 <b>${esc(rec?.name ?? "")}</b>이 영업 중이에요(${esc(rec?.address ?? "")}). 같은 곳일 수 있지만 이름만으로는 정하지 않아요.`;
    case "other":
      return `빵집 이름이라 제과점으로 등록됐을 수 있어요. 지금은 휴게·일반음식점 자료만 맞춰 봐서 판단하지 않았어요.`;
    case "open":
      if (r.byArea) return `${esc(rec?.address ?? "")} <span class="fnote">지점 이름 없이 '${esc(rec?.name ?? "")}'로 등록, 주소의 '${esc(r.byArea)}'로 맞춤</span>`;
      return `${esc(rec?.address ?? "")}${r.sameName && r.sameName > 1 ? ` <span class="fnote">${place}에 같은 이름 ${r.sameName}곳</span>` : ""}`;
    default:
      return "공공데이터포털이 답하지 않았거나 결과가 너무 많아 잘렸어요. 다음 확인 때 다시 봐요.";
  }
}

function badParts(fc: FactCheck, place: string, sentence = false): string[] {
  const t = fc.totals;
  const end = (x: string, y: string) => (sentence ? y : x);
  const bad: string[] = [];
  if (t.closed) bad.push(`${t.closed}곳은 ${end("폐업 기록만", "폐업 기록만 있어요.")}`);
  if (t.elsewhere) bad.push(`${t.elsewhere}곳은 ${place} 인허가에 ${end("같은 이름이 없음", "같은 이름이 없어요.")}`);
  if (t.none) bad.push(`${t.none}곳은 ${end("인허가 자료에 없음", "인허가 자료에 없어요.")}`);
  if (t.similar) bad.push(`${t.similar}곳은 ${end("이름이 조금 다른 곳이 영업 중", "이름이 조금 다른 곳이 영업 중이에요.")}`);
  return bad;
}

/** 한 줄 요약 (홈과 가게 화면도 같이 씀) */
export function factHeadline(fc: FactCheck, place: string): string {
  const bad = badParts(fc, place);
  const unk = fc.totals.unknown ? ` 아직 확인 못 한 곳이 ${fc.totals.unknown}곳 있어요.` : "";
  return `AI 답에 나온 ${fc.rows.length}곳 중 <b>${fc.totals.open}곳 영업 중 확인</b>${bad.length ? `, ${bad.join(", ")}` : ""}.${unk}`;
}

/** 폐업 기록 뒤에도 출석: 최근 8주 AI 도장 (폐업일 전 주는 흐리게) */
export function ghostBlock(g: Ghost, seed: string, src: string): string {
  const cells = g.weeks.map((w) => `<div class="gwk${w.afterClose ? "" : " pre"}">${w.rank === null ? dot() : stamp(w.rank || 1, seed + w.week)}<small>${md(w.week)}</small></div>`).join("");
  return `<div class="ghost"><p>${ghostLine(g)} ${tag("raw", `${src.replace(/\/results.*$/, "/history")}?entity=…&weeks=8: points[].mentioned, rank`)}</p><div class="gstrip">${cells}</div></div>`;
}

export function factPage(o: { slug: string; place: string; category: string; latest: Results; prev?: Results; fc?: FactCheck; findHref: string; ghosts?: Map<string, Ghost>; seats?: Map<string, RowSeat> }): string {
  const { latest, fc, place } = o;
  const [catKey, regionSlug] = o.slug.split("--");
  const grQ = grUrl.question(latest.question.slug);
  const grC = catKey && regionSlug ? grUrl.category(catKey, regionSlug) : undefined;
  // 가게 id → GenRank.com 가게 페이지 (results.entities와 답 속 entities에서)
  const slugOf = new Map<string, string>();
  for (const e of latest.entities ?? []) if (e.slug) slugOf.set(e.id, e.slug);
  for (const resp of latest.responses) for (const e of resp.entities) if (e.slug && !slugOf.has(e.id)) slugOf.set(e.id, e.slug);
  const shopLink = (r: { id: string; name: string }) => grA(slugOf.has(r.id) ? grUrl.entity(slugOf.get(r.id)!) : undefined, esc(r.name));
  const q = latest.question.text;
  const week = latest.week_start;
  const src = `/questions/${latest.question.slug}/results?week=${week}`;
  const lic = fc?.services.join(", ") || "업종에 맞는 인허가";
  let main = "";
  if (!fc) {
    const named = namedThisWeek(latest);
    main = `<div class="sec">확인하는 중<span>${md(week)} 측정</span></div>
<p class="big1"><b>${named.length}곳 확인 중</b>공공데이터포털이 느려서 2~4분 걸려요. 잠시 뒤 이 화면을 다시 열어 주세요.</p>
<p class="note">${named.map((r) => `${shopLink(r)} (${who(r as FactRow)})`).join(", ")}</p>`;
  } else {
    // 폐업, 다른 지역, 자료에 없음 순서로 (같으면 여러 AI가 댄 곳 먼저)
    const probs = fc.rows.filter((r) => PROBLEM.includes(r.status))
      .sort((a, b) => PROBLEM.indexOf(a.status) - PROBLEM.indexOf(b.status) || b.models.length - a.models.length);
    const opens = fc.rows.filter((r) => r.status === "open");
    const unk = fc.rows.filter((r) => r.status === "unknown" || r.status === "other");
    const sims = fc.rows.filter((r) => r.status === "similar");
    const cols: FactStatus[] = ["open", "closed", "elsewhere", "none", "similar", "other", "unknown"];
    const shown = cols.filter((c) => c === "open" || fc.totals[c] > 0);
    const short: Record<FactStatus, string> = { open: "영업 중", closed: "폐업만", elsewhere: `${place} 인허가에 없는 이름`, none: "자료에 없음", similar: "이름 조금 다름", other: "다른 인허가", unknown: "확인 못 함" };
    const head = shown.map((c) => `<th>${esc(short[c])}</th>`).join("");
    const perModel = fc.perModel.map((m) => {
      if (!m.named) return `<tr class="off"><td class="n">${esc(m.label)}</td><td colspan="${shown.length + 1}">가게 이름 없이 글만 요약</td></tr>`;
      return `<tr><td class="n">${esc(m.label)}</td><td>${m.named}</td>${shown.map((c) => `<td${PROBLEM.includes(c) && m.counts[c] ? ' class="bad"' : ""}>${m.counts[c] || ""}</td>`).join("")}</tr>`;
    }).join("");
    const item = (r: FactRow) => `<li><div class="fh"><b>${shopLink(r)}</b><span class="fs ${r.status}">${esc(r.status === "elsewhere" ? `${place} 인허가에 없는 이름` : FACT_LABEL[r.status])}</span></div><p>${who(r)}</p><p>${detail(r, place)}</p>${r.status === "closed" && o.ghosts?.has(r.id) ? ghostBlock(o.ghosts.get(r.id)!, r.id, src) : ""}${r.status === "closed" && o.seats?.has(r.id) ? nowLine(o.seats.get(r.id)!.seat, o.seats.get(r.id)!.now, o.seats.get(r.id)!.nowWeeks, r.record?.closedOn) : ""}${mapActs(r.name, place, r.status, { slug: o.slug, id: r.id })}</li>`;
    main = `<div class="sec">AI가 댄 가게, 인허가 자료와 맞춰 보기<span>${md(week)} 측정, ${kstTime(fc.checkedAt)} 확인</span></div>
<p class="big1"><b>${fc.rows.length}곳 중 ${fc.totals.open}곳 영업 중</b>${badParts(fc, place, true).join(" ") || (fc.totals.unknown ? "" : "모두 이 지역에서 영업 중으로 확인됐어요.")}${fc.totals.unknown ? ` 아직 확인 못 한 곳 ${fc.totals.unknown}곳은 ${fc.limited ? `공공데이터포털 하루 호출 한도(${esc(fc.limited.services.join(", "))})가 풀리는 ${kstTime(fc.limited.until)} 뒤에` : "공공데이터포털이 답하는 대로 5분마다"} 이어서 확인해요.` : ""} ${tag("pub", `행정안전부 인허가 조회서비스(${lic}): 사업장명 LIKE 검색, 영업상태명`)}</p>
<div class="scroll"><table class="t1 fct"><tr><th>AI</th><th>댄 곳</th>${head}</tr>${perModel}</table></div>
<p class="note">AI마다 이번 주 답에 이름을 댄 가게를 셌어요. 가게 이름을 누르면 GenRank.com 가게 페이지, AI별 답 원문은 ${grA(grQ, "GenRank.com 질문 페이지")}에 있어요. ${tag("raw", `${src}: responses[].entities[] (지금 측정하는 AI 6개, 예약·지도 서비스 이름 제외)`)} ${tag("calc", "가게마다 인허가 확인 결과를 AI별로 더한 값")}</p>
${probs.length ? `<div class="sec">맞지 않는 곳 ${probs.length}곳</div><ul class="flist">${probs.map(item).join("")}</ul>
<div class="why"><b>사장님께:</b> AI가 폐업 기록만 남은 곳을 댔다면 그 답을 본 손님은 헛걸음해요. 인허가에 없는 이름은 다른 이름으로 등록된 곳일 수 있어 한 번 더 봐요. 그 AI가 읽는 곳에 우리 가게 정보를 채우면 들어갈 수 있는 빈자리예요. ${tag("rule", "출석부 해석: 인허가 확인 결과로 낸 말")}</div>` : `<p class="note">${fc.totals.unknown ? `지금까지 확인한 ${fc.rows.length - fc.totals.unknown}곳 중엔 맞지 않는 곳이 없어요. 남은 ${fc.totals.unknown}곳은 확인 중이에요.` : "이번 주엔 맞지 않는 곳이 없어요."}</p>`}
${sims.length ? `<div class="sec">이름이 조금 다른 곳 ${sims.length}곳</div><ul class="flist">${sims.map(item).join("")}</ul>` : ""}
${unk.length ? `<div class="sec">판단하지 않은 곳 ${unk.length}곳</div><ul class="flist">${unk.map(item).join("")}</ul>` : ""}
${opens.length ? `<details><summary>영업 중 확인된 ${opens.length}곳 보기</summary><ul class="flist">${opens.map(item).join("")}</ul></details>` : ""}`;
  }
  const next = nextBlock({ slug: o.slug, place, label: `${place.replace(/(광역시|특별자치도|특별자치시|특별시|도)$/, "")} ${o.category}`, latest, prev: o.prev, fc, slugOf, ghosts: o.ghosts?.size ?? 0 });
  const body = `<div class="cols"><section class="col">
<h1>AI가 추천한 ${esc(place)} ${esc(o.category)},<br>실제로 문을 열었을까?</h1>
<p class="lead">손님이 <b>“${grA(grQ, esc(q), "gr q")}”</b>라고 물었을 때 AI 6개가 댄 가게를 정부 인허가 자료와 맞춰 봤어요. AI 답에는 폐업 기록만 남은 곳이나 이 지역 인허가에 없는 이름이 섞일 수 있어요.</p>
${main}
${next}
</section><section class="col">
<div class="sec">이렇게 맞춰 봐요</div>
<p class="note">1. ${grA(grQ, "GenRank.com")}이 ${mdKo(week)}에 AI 6개에 물은 답에서 가게 이름을 모아요.${grC ? ` 이 업종 지역 순위는 ${grA(grC, `GenRank.com ${esc(place)} ${esc(o.category)} 페이지`)}에 있어요.` : ""}<br>
2. 이름마다 행정안전부 인허가 자료(${esc(lic)})를 전국에서 찾고, 못 찾으면 이름의 고유한 부분으로 이 시도 안을 한 번 더 찾아요.<br>
3. 띄어쓰기, 괄호, 앞뒤 지역 이름만 다르고 나머지가 똑같을 때 같은 가게로 봐요. 이 지역 안에 영업 중인 같은 이름이 있으면 '영업 중', 폐업 기록만 있으면 '폐업 기록만'이에요. 체인점이 지점 이름 없이 등록된 경우(예: '준오헤어')는 주소에 지점 자리(예: 서면)가 들어 있을 때만 같은 곳으로 봐요.<br>
4. 공공데이터포털이 답하지 않거나 결과가 100건 넘게 잘린 이름은 없다고 하지 않고 '확인 못 함'으로 두고 다음에 다시 봐요.</p>
${/광주/.test(place) ? `<p class="note">인허가 주소는 바뀐 행정구역 이름(전남광주통합특별시)으로 나와요. 광주 다섯 구 주소만 ${esc(place)}로 봐요.</p>` : ""}
<p class="note">이름이 같아도 다른 가게일 수 있고, 인허가 이름과 간판 이름이 다르면 '자료에 없음'으로 나올 수 있어요. 주인이 바뀌면 옛 등록은 폐업으로 남고 새 등록은 다른 이름일 수도 있어요. 그래서 '틀렸다'가 아니라 '맞지 않는다'고 적어요.</p>
<p class="note"><a href="${esc(o.findHref)}">우리 가게 출석부 보기</a></p>
</section></div>`;
  return layout({
    sources: [{ href: grQ, label: "질문 페이지" }, ...(grC ? [{ href: grC, label: "업종 순위 페이지" }] : [])],
    canonical: `/q/${o.slug}`,
    // 확인이 이어지면 숫자가 바뀌므로 그때마다 다른 그림 주소
    ogImage: `/og/q/${o.slug}.png?w=${week}&c=${fc ? `${fc.totals.open}-${fc.totals.unknown}-${fc.rows.length}` : "0"}`,
    title: `AI가 추천한 ${place} ${o.category}, 실제로 문을 열었을까? | AI 출석부`,
    description: fc ? `${q}: ${factHeadline(fc, place).replace(/<[^>]+>/g, "")}` : `${q}: AI가 댄 가게를 인허가 자료와 맞춰 보는 중`,
    week,
    body,
  });
}
