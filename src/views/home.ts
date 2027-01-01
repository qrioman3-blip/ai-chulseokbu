import type { RowSeat } from "../routes.js";
import { DEMOS, MODELS, modelLabel } from "../config.js";
import { dot, esc, ga, grA, grUrl, layout, md, mdKo, addDays, stamp, tag, type Source } from "../html.js";
import type { Results } from "../genrank.js";
import { questionSpread } from "../ledger.js";
import type { Ctx } from "../service.js";
import { regionLabel } from "../service.js";
import type { FactCheck } from "../factcheck.js";
import { kstTime } from "./facts.js";
import { mapActs } from "./next.js";
import { ghostLine, type Ghost } from "../ghost.js";
import { josa } from "./seat.js";

/** 같은 자리 예시: 폐업한 울트라 마린(지하1층) 자리에 2026년 8월 연 우투아. 가게 출석부 아래 같은 자리 출석부로 바로 간다 */
export const SEAT_DEMO = { href: "/s/places-cafes--jeju/4259b7bb-f1e6-4bc2-825d-847d85d5003e#seat", label: "제주 우투아 (옛 울트라 마린 자리)" };
/** 주소로 찾기 예시: 2024.02.05 폐업한 풍뉴가 자리(2024.02.07 풍류 소제 허가) */
export const PLACE_DEMO = { href: "/place?region=daejeon&category=places-cafes&addr=" + encodeURIComponent("수향길 31"), label: "주소로: 대전 수향길 31 (옛 풍뉴가 자리)" };

/** 첫 화면 사실 확인 카드 하나 (예시 질문마다) */
export type FactCard = { slug: string; label: string; place: string; week: string; fc?: FactCheck;
  /** 카드에 예로 든 폐업 가게가 폐업 기록 뒤에도 AI 답에 나온 주 */
  ghost?: { id: string; g: Ghost };
  /** GenRank.com 질문 슬러그와 가게 id → GenRank.com 가게 슬러그 (원래 페이지 링크용) */
  gq?: string; ents?: Record<string, string>;
  /** 그 폐업 가게 주소에 지금 영업 중인 가게 */
  seat?: RowSeat };

export function homePage(ctx: Ctx, demo: Results | undefined, pre?: { region: string; category: string }, cards: FactCard[] = [], head?: SeatHeadline): string {
  const week = demo?.week_start;
  const regions = ctx.regions.filter((r) => r.leaves.some((l) => l.published));
  const pairs: Record<string, [string, string][]> = {};
  for (const r of regions) {
    pairs[r.slug] = r.leaves.filter((l) => l.published)
      .map((l) => [l.key, ctx.categoryNames[l.key] ?? l.key] as [string, string])
      .sort((a, b) => a[1].localeCompare(b[1], "ko"));
  }
  const d0 = DEMOS[0];
  // 사실 확인 화면에서 넘어오면 그 지역·업종을 골라 둔다
  const sel = pre && pairs[pre.region]?.some(([k]) => k === pre.category) ? pre : { region: d0.region, category: d0.category };
  const regionOpts = regions
    .map((r) => [r.slug, regionLabel(ctx, r)] as const)
    .sort((a, b) => a[1].localeCompare(b[1], "ko"))
    .map(([s, n]) => `<option value="${esc(s)}"${s === sel.region ? " selected" : ""}>${esc(n)}</option>`).join("");
  const catOpts = (pairs[sel.region] ?? []).map(([k, n]) => `<option value="${esc(k)}"${k === sel.category ? " selected" : ""}>${esc(n)}</option>`).join("");

  let example = "";
  let evidence = "";
  if (demo) {
    const sp = questionSpread(demo);
    const me = sp.shops.find((s) => s.id === d0.entity);
    const naming = MODELS.filter((m) => (sp.perModel[m.id] ?? 0) > 0).length;
    if (me) {
      const parts = me.models.sort((a, b) => a.rank - b.rank).map((m) => `${modelLabel(m.id)} ${m.rank}번째`).join(", ");
      example = `<p class="ex1">예) <b>${esc(me.name)}</b>: ${md(week)}에 가게 이름을 대는 AI ${naming}개 중 <b>${me.models.length}개</b>가 불렀어요 (${esc(parts)}). 도장 숫자는 그 AI 답 속 순서라 작을수록 앞이에요.</p>`;
    }
    evidence = problemsBlock(cards) + evidenceBlock(demo, sp, d0.entity);
  }

  const quick = cards.map((c) => `<a href="/q/${esc(c.slug)}">${esc(c.label)}</a>`).join("") + (cards.length ? `<a href="/ghosts/places-cafes">12개 지역 문 닫은 카페</a>` : "");
  // 첫 화면은 읽기보다 쓰기 먼저: 제목 한 줄 → 지역·업종 고르고 버튼 (또는 예시 한 번 누르기) → 결과 카드 → 설명
  const body = `<div class="cols"><section class="col">
<h1>문 닫은 가게,<br>AI는 아직 부르고 있을까?</h1>
<p class="lead1">이번 주 AI 6개가 추천한 가게를 정부 인허가와 맞춰, 문 닫은 곳과 그 자리의 지금 가게를 찾아요.</p>
<p class="back" id="qback" data-week="${esc(week ?? "")}" hidden></p>
<section class="reps" id="reps" hidden><h2>내가 지도에 폐업을 알린 곳</h2><ul></ul><p class="note">알린 가게는 이 휴대폰에만 기억해요. 일요일 측정이 새로 나오면 그 가게를 AI가 아직 부르는지 여기서 바로 보여 드려요.</p></section>
${head ? `<div class="fcards first">${seatCard(head)}</div>` : ""}
<form class="find" id="f-find" action="/check" method="get" autocomplete="off">
<div class="field"><label for="f-region">지역</label><select id="f-region" name="region">${regionOpts}</select></div>
<div class="field"><label for="f-cat">업종</label><select id="f-cat" name="category">${catOpts}</select></div>
<button class="btn" type="submit">이 동네 AI 추천 사실 확인</button>
</form>
${quick ? `<div class="chips">바로 보기 ${quick}</div>` : ""}
${cardsBlock(cards)}
${againLine(cards, week)}
<div class="mine">
<p class="mine-h">사장님이면, 우리 가게도 같이</p>
<p class="hint">위에서 고른 지역·업종에서 이름을 넣으면 최근 8주 AI별 출석 도장과, 안 불러 준 AI가 읽은 곳을 보여 줘요. <b>새로 연 가게면</b> 같은 주소에서 문 닫은 옛 가게를 AI가 아직 부르는지도 나란히 보여 줘요.</p>
<div class="field"><label for="f-name">우리 가게 이름</label><input id="f-name" name="name" form="f-find" minlength="2" maxlength="40" placeholder="예) 완플란트" aria-autocomplete="list" aria-controls="f-sugg"></div>
<ul class="sugg" id="f-sugg" role="listbox" hidden></ul>
<div class="field opt"><label for="f-site">홈페이지나 블로그 주소 (선택)</label><input id="f-site" name="site" form="f-find" type="url" inputmode="url" placeholder="https://" maxlength="200"><p class="hint">AI 답의 링크가 우리 글인지 맞춰 볼 때 써요. 저장하지 않아요.</p></div>
<button class="btn ghost" type="submit" form="f-find" formaction="/find">우리 가게 출석부 보기</button>
<div class="field addr"><label for="f-addr">이름 대신 가게 주소로 (새로 연 가게)</label><input id="f-addr" name="addr" form="f-find" maxlength="80" placeholder="예) 대종로 480"><p class="hint">도로명 주소의 길 이름과 건물 번호로, 이 자리에서 문 닫은 옛 가게를 AI가 아직 부르는지 찾아요.</p></div>
<button class="btn ghost" type="submit" form="f-find" formaction="/place">이 자리 옛 가게 보기</button>
</div>
${example}
<div class="chips">예시 가게 ${DEMOS.map((x) => `<a href="/s/${esc(x.category)}--${esc(x.region)}/${esc(x.entity)}">${esc(x.note)}</a>`).join("")}<a href="${esc(SEAT_DEMO.href)}">${esc(SEAT_DEMO.label)}</a><a href="${esc(PLACE_DEMO.href)}">${esc(PLACE_DEMO.label)}</a></div>
<p class="diff">GenRank가 매주 일요일 새벽 AI 6개에 같은 질문을 해요. ${week ? `지금 보이는 건 <b>${mdKo(week)}</b> 측정, 다음 측정은 <b>${mdKo(addDays(week, 7))}</b>.` : ""} 숫자 옆 표시를 누르면 어느 API 어느 칸에서 왔는지 보여요.</p>
<p class="note">손님이 <b>“${grA(demo ? grUrl.question(demo.question.slug) : undefined, esc(demo?.question.text ?? "광주 치과 추천해 줘"), "gr q")}”</b>라고 물으면 네이버 AI 브리핑, 네이버 AI탭, ChatGPT, Claude, Gemini, 구글 AI 개요가 가게를 댑니다. AI 출석부는 그 가게를 <b>정부 인허가 자료와 한 곳씩 맞춰</b> 폐업 기록만 남은 곳과 이 동네 인허가에 없는 이름을 골라내요. 손님에겐 헛걸음, 사장님에겐 우리 가게가 들어갈 빈자리예요.</p>
${nowBlock()}
</section>
<section class="col">${evidence}</section></div>
<script type="application/json" id="pairs">${JSON.stringify(compactPairs(pairs)).replace(/</g, "\\u003c")}</script>`;

  const sources: Source[] = demo ? [
    { href: grUrl.question(demo.question.slug), label: "질문 페이지" },
    { href: grUrl.category(d0.category, d0.region), label: `${d0.note} 업종 페이지` },
  ] : [];
  return layout({
    sources,
    canonical: "/",
    ogImage: `/og/home.png${week ? `?w=${week}` : ""}`,
    title: "AI 출석부: 문 닫은 가게, AI는 아직 부르고 있을까?",
    description: "AI 6개가 이번 주 추천한 동네 가게를 정부 인허가 자료와 맞춰 폐업 기록만 남은 곳을 골라내고, 폐업 뒤에도 몇 주째 어느 AI가 부르는지 8주 도장으로 보여 줘요. GenRank.com 데이터.",
    week,
    body,
  });
}

/** 지역마다 업종 이름을 다 넣으면 무거워서, 업종 목록 하나 + 지역별 번호로 보낸다 */
function compactPairs(pairs: Record<string, [string, string][]>) {
  const cats: [string, string][] = [];
  const idx = new Map<string, number>();
  const regions: Record<string, number[]> = {};
  for (const [r, list] of Object.entries(pairs)) {
    regions[r] = list.map(([k, n]) => {
      if (!idx.has(k)) { idx.set(k, cats.length); cats.push([k, n]); }
      return idx.get(k)!;
    });
  }
  return { cats, regions };
}

function evidenceBlock(r: Results, sp: ReturnType<typeof questionSpread>, meId: string): string {
  const silent = MODELS.filter((m) => (sp.perModel[m.id] ?? 0) === 0);
  const cols = [...MODELS.filter((m) => (sp.perModel[m.id] ?? 0) > 0), ...silent];
  // 보여 줄 줄: 두 AI 이상이 댄 가게 + AI마다 1번째 가게
  const rows: typeof sp.shops = [];
  for (const s of sp.shared) rows.push(s);
  for (const f of sp.firstByModel) {
    const s = sp.shops.find((x) => x.id === f.shop.id);
    if (s && !rows.includes(s)) rows.push(s);
  }
  const head = cols.map((m) => {
    const off = (sp.perModel[m.id] ?? 0) === 0;
    return `<th${off ? ' class="off"' : ""} title="${esc(m.label)}"><span class="l">${esc(m.label).replace(" ", "<br>")}</span><span class="s">${esc(m.short)}</span><small>${sp.perModel[m.id] ?? 0}곳</small></th>`;
  }).join("");
  const body = rows.map((s) => {
    const cells = cols.map((m) => {
      if ((sp.perModel[m.id] ?? 0) === 0) return `<td class="off"></td>`;
      const hit = s.models.find((x) => x.id === m.id);
      return `<td>${hit ? stamp(hit.rank, s.id + m.id) : dot()}</td>`;
    }).join("");
    return `<tr${s.id === meId ? ' class="me"' : ""}><td class="n">${grA(s.slug ? grUrl.entity(s.slug) : undefined, esc(s.name))}</td>${cells}</tr>`;
  }).join("");
  const rest = sp.total - rows.length;
  const others = sp.shops.filter((s) => !rows.includes(s)).map((s) => `${grA(s.slug ? grUrl.entity(s.slug) : undefined, esc(s.name))} (${s.models.map((m) => modelLabel(m.id) + " " + m.rank).join(", ")})`).join(", ");
  const label = esc(r.question.text.replace(/ 추천해 줘$/, ""));
  return `<div class="sec"><strong>${grA(grUrl.question(r.question.slug), label)}, 같은 질문에 다른 답</strong><span>${md(r.week_start)} 측정</span></div>
<p class="big1">AI 답에 이름이 나온 곳 ${sp.total}곳 중<b>${sp.one}곳은 AI 한 개에서만</b>나왔어요. ${sp.threePlus ? `AI 세 개 이상이 같이 부른 곳은 ${sp.threePlus}곳이에요.` : "AI 세 개 이상이 같이 부른 곳은 없어요."}${sp.platforms.length ? ` ${esc(sp.platforms.join(", "))}처럼 가게가 아닌 서비스 이름은 빼고 셌어요.` : ""} ${tag("calc", `/questions/${r.question.slug}/results: responses[].entities[]를 entity id로 묶어 센 값 (예약·지도 서비스 이름 제외)`)}</p>
<div class="legend"><div><div class="st f">1</div>그 AI 답에서 1~3번째</div><div><div class="st">4</div>4번째부터</div><div>${dot()}이름 안 나옴</div></div>
<div class="scroll"><table class="t1" style="margin-top:8px"><tr><th>가게</th>${head}</tr>${body}</table></div>
<p class="note">AI 두 개 이상에서 나온 곳과, AI마다 첫 번째로 부른 곳이에요. 가게 이름을 누르면 GenRank.com 가게 페이지, 위 제목을 누르면 ${grA(grUrl.question(r.question.slug), "GenRank.com 질문 페이지")}로 가요.${silent.length ? ` ${silent.map((m) => m.label).join(", ")}는 이 질문에 가게 이름 없이 글만 요약했어요.` : ""} ${tag("raw", `/questions/${r.question.slug}/results: responses[].entities[].rank`)}</p>
${rest > 0 ? `<details><summary>나머지 ${rest}곳 보기</summary><p class="note">${others}</p></details>` : ""}`;
}

/** 맞지 않는 곳 중 가장 앞에 보일 한 곳 (폐업 > 다른 지역 > 자료에 없음, 같으면 AI 답에서 앞 순서) */
export function worst(fc: FactCheck) {
  const order = ["closed", "elsewhere", "none"] as const;
  const best = (r: FactCheck["rows"][number]) => Math.min(...r.models.map((m) => m.rank));
  for (const st of order) {
    const xs = fc.rows.filter((r) => r.status === st).sort((a, b) => best(a) - best(b));
    if (xs.length) return xs[0];
  }
  return undefined;
}

/** 첫 화면 카드: 예시 질문마다 이번 주 AI 추천 사실 확인 한 줄 */
/** 첫 화면 맨 앞 카드: 12개 지역 카페에서 문 닫은 가게 자리에 지금 다른 가게가 있는데, AI가 옛 이름을 가장 오래 부른 곳 */
export type SeatHeadline = {
  week?: string; checked: number; closed: number; taken: number; href: string;
  /** GenRank.com 질문 슬러그(그 지역 카페 질문), 옛 가게 슬러그: 카드 안에서 원래 페이지로 */
  gq?: string; gent?: string; cat?: string;
  /** 지도 폐업 알리기와 '내가 알린 곳' 기억용: 질문 슬러그(우리 주소 기준), 가게 id, 지도 검색에 붙일 지역 이름 */
  rep?: { slug: string; id: string; place: string };
  name: string; place: string; closedOn?: string; days: number; named: number; measured: number;
  now: string; nowOn: string; nowNamed?: number; nowMeasured?: number;
};

export function seatCard(h: SeatHeadline): string {
  const nowAi = h.nowMeasured ? (h.nowNamed ? `${h.nowNamed}주` : "한 번도 안 나옴") : "";
  const gr = [h.gq ? grA(grUrl.question(h.gq), `${esc(h.place)} ${esc(h.cat ?? "카페")} 질문`) : "", h.gent ? grA(grUrl.entity(h.gent), esc(h.name)) : ""].filter(Boolean).join(", ");
  // 카드 전체를 링크로 두면 안에 GenRank.com 링크를 못 넣어서, 제목만 12개 지역 화면으로
  return `<div class="fcard seat"><span class="k">12개 지역 카페, 같은 자리<em>${h.week ? `${md(h.week)} 측정` : ""}</em></span><a class="t" href="${esc(h.href)}"><b>그 자리엔 지금 ${esc(h.now)}, AI는 아직 ${esc(h.name)}</b></a><span class="s"><b>${esc(h.place)} ${esc(h.name)}</b>: ${h.closedOn ? ymd(h.closedOn) + " " : ""}폐업 기록, 폐업 ${h.days.toLocaleString("ko-KR")}일 뒤 최근 ${h.measured}주 중 <b>${h.named}주</b> AI 답에 나옴. 같은 주소의 <b>${esc(h.now)}</b>${josa(h.now, "은", "는")} ${ymd(h.nowOn)} 허가, 영업 중${nowAi ? `, AI 답엔 ${nowAi}` : ""}. 12개 지역 ${h.checked}곳 중 ${h.closed}곳 폐업 기록만, ${h.taken}곳은 그 자리에 다른 이름 가게. ${tag("pub", "행정안전부 인허가: 도로명 주소(ROAD_NM_ADDR)로 같은 건물·층 찾기")}</span>${h.rep ? mapActs(h.name, h.rep.place, "closed", { slug: h.rep.slug, id: h.rep.id }) : ""}<span class="s">${gr ? `GenRank.com 원래 페이지: ${gr} · ` : ""}<a href="${esc(h.href)}">12개 지역 문 닫은 곳 모두 보기</a></span></div>`;
}

export function cardsBlock(cards: FactCard[], head?: SeatHeadline): string {
  if (!cards.length && !head) return "";
  const scored = cards.map((c) => {
    const t = c.fc?.totals;
    const bad = t ? t.closed + t.elsewhere + t.none : 0;
    return { c, bad };
  }).sort((a, b) => b.bad - a.bad);
  const items = scored.map(({ c }) => {
    const fc = c.fc;
    let big = "확인하는 중";
    let sub = "공공데이터포털에서 이름을 찾는 중이에요. 몇 분 뒤 채워져요.";
    if (fc) {
      const t = fc.totals;
      const w = worst(fc);
      const parts: string[] = [];
      if (t.closed) parts.push(`${t.closed}곳 폐업 기록만`);
      if (t.elsewhere) parts.push(`${t.elsewhere}곳 ${esc(c.place)} 인허가에 없는 이름`);
      if (t.none) parts.push(`${t.none}곳 인허가 자료에 없음`);
      big = parts.length ? `${fc.rows.length}곳 중 ${parts.slice(0, 2).join(", ")}` : `${fc.rows.length}곳 중 ${t.open}곳 영업 중 확인`;
      if (w) {
        const who = w.models.slice().sort((a, b) => a.rank - b.rank)[0];
        const g = c.ghost?.id === w.id ? c.ghost.g : undefined;
        if (g && w.status === "closed") {
          // 폐업 기록 뒤에도 AI가 부르는 가게가 있으면 그 사실이 카드 제목 (남에게 보여 줄 한 줄)
          big = `폐업 기록 ${g.days}일 뒤에도 ${ga(modelLabel(who.id))} ${who.rank}번째로 추천`;
          const now = c.seat?.now[0];
          sub = `<b>${esc(w.name)}</b>: ${w.record?.closedOn ? ymd(w.record.closedOn) + " " : ""}폐업 기록, 폐업 뒤 최근 ${g.measured}주 중 <b>${g.named}주</b> AI 답에 나옴.${now ? ` 그 자리엔 지금 <b>${esc(now.name)}</b>(${ymd(now.licensedOn.replace(/-/g, ""))} 허가, 영업 중).` : ""} 이 질문 ${parts.length ? `${fc.rows.length}곳 중 ${parts.slice(0, 2).join(", ")}` : ""} ${tag("raw", "/questions/{slug}/history?entity=: points[].mentioned")}`;
        } else {
          const what = w.status === "closed" ? `${w.record?.closedOn ? ymd(w.record.closedOn) + " " : ""}폐업` : w.status === "elsewhere" ? `같은 이름 인허가는 ${esc(w.where ?? "다른 지역")}에만` : "인허가 자료에 없음";
          sub = `예) ${ga(modelLabel(who.id))} ${who.rank}번째로 댄 <b>${esc(w.name)}</b>: ${what}`;
        }
      } else {
        sub = t.unknown
          ? fc.limited ? `${t.unknown}곳은 공공데이터포털 하루 한도(${esc(fc.limited.services.join(", "))})가 풀리는 ${kstTime(fc.limited.until)} 뒤에 확인해요.` : `${t.unknown}곳은 아직 확인 중이에요.`
          : "이번 주엔 맞지 않는 곳이 없어요.";
      }
    }
    return `<a class="fcard" href="/q/${esc(c.slug)}"><span class="k">${esc(c.label)}<em>${md(c.week)} 측정</em></span><b>${big}</b><span class="s">${sub}</span></a>`;
  }).join("");
  const orig = scored.filter(({ c }) => c.gq).map(({ c }) => grA(grUrl.question(c.gq!), esc(c.label))).join(", ");
  return `<div class="fcards">${head ? seatCard(head) : ""}${items}</div><p class="small">${orig ? `AI 답 원문은 GenRank.com 질문 페이지: ${orig}. ` : ""}AI 답 ${tag("raw", "/questions/{slug}/results: responses[].entities[]")} 영업 상태 ${tag("pub", "행정안전부 인허가 조회서비스: 사업장명, 영업상태명, 폐업일자")}</p>`;
}

/** 다시 찾아올 이유: 다음 측정 날짜, 질문별 일요일 아침 알림 (지난번 본 질문은 제목 아래 #qback, app.js가 채움) */
export function againLine(cards: FactCard[], week?: string): string {
  if (!week) return "";
  const cal = cards.map((c) => `<a href="/cal.ics?path=${encodeURIComponent(`/q/${c.slug}`)}&amp;name=${encodeURIComponent(c.label)}">${esc(c.label)}</a>`).join(", ");
  return `<p class="again1">AI 답은 매주 바뀌어요. 다음 측정은 <b>${mdKo(addDays(week, 7))}</b> 새벽이고, 그때 맞지 않는 곳을 다시 골라요.${cal ? ` 일요일 아침 9시 캘린더 알림: ${cal}` : ""}</p>`;
}

/** 사장님이 지금은 어떻게 하는지, 출석부로 무엇이 달라지는지 */
function nowBlock(): string {
  return `<div class="now"><div><h3>지금은</h3><p>사장님은 AI 앱을 하나씩 열어 직접 물어봐요. 우리 가게가 안 나오면 왜 안 나오는지, 대신 나온 곳이 아직 영업하는지 모른 채 넘어가요.</p></div>
<div><h3>출석부로는</h3><p>일요일 측정이 끝나면 AI 6개가 댄 곳 중 폐업 기록만 남은 곳과 이 지역 인허가에 없는 이름을 골라 주고, 우리 가게는 AI별 출석 도장, 그 AI가 읽은 곳, 이번 주 할 일 하나로 이어져요.</p></div></div>`;
}

const ymd = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6)}` : s.slice(0, 10).replace(/-/g, "."));

const STATUS_TEXT = { closed: "폐업 기록만", elsewhere: "이 지역 인허가에 없는 이름", none: "인허가 자료에 없음" } as const;

/** 예시 질문 셋에서 이번 주 AI가 댄 곳 중 맞지 않는 곳 (폐업 먼저, AI 답에서 앞 순서 먼저) */
export function problemsBlock(cards: FactCard[]): string {
  const order = ["closed", "elsewhere", "none"] as const;
  const best = (r: FactCheck["rows"][number]) => Math.min(...r.models.map((m) => m.rank));
  const rows = cards.flatMap((c) => (c.fc?.rows ?? [])
    .filter((r): r is typeof r & { status: (typeof order)[number] } => (order as readonly string[]).includes(r.status))
    .map((r) => ({ c, r })))
    .sort((a, b) => order.indexOf(a.r.status) - order.indexOf(b.r.status) || best(a.r) - best(b.r))
    .slice(0, 6);
  const checked = cards.filter((c) => c.fc).map((c) => c.fc!.checkedAt).sort().pop();
  if (!rows.length) {
    return `<div class="sec"><strong>이번 주 AI가 댄 곳 중 맞지 않는 곳</strong><span>${checked ? `${kstTime(checked)} 확인` : "확인 중"}</span></div>
<p class="note">${cards.some((c) => c.fc) ? "지금까지 확인한 곳 중엔 폐업 기록만 있거나 이 지역 인허가에 없는 이름이 없어요." : "예시 질문 셋을 행정안전부 인허가 자료와 맞춰 보는 중이에요. 몇 분 뒤 채워져요."}</p>`;
  }
  const items = rows.map(({ c, r }) => {
    const who = r.models.slice().sort((a, b) => a.rank - b.rank).map((m) => `${esc(modelLabel(m.id))} ${m.rank}번째`).join(", ");
    const what = r.status === "closed" ? [esc(r.record?.address ?? ""), r.record?.closedOn ? `${ymd(r.record.closedOn)} 폐업` : "폐업"].filter(Boolean).join(", ")
      : r.status === "elsewhere" ? `같은 이름 인허가는 ${esc(r.where ?? "다른 지역")}에만 있어요. 인허가와 다른 이름을 쓰는 곳일 수 있어요` : "다른 이름으로 등록됐거나 인허가가 따로 없는 곳일 수 있어요";
    const ent = c.ents?.[r.id];
    return `<li><div class="fh"><b>${grA(ent ? grUrl.entity(ent) : undefined, esc(r.name))}</b><span class="fs ${r.status}">${STATUS_TEXT[r.status]}</span></div><p><a href="/q/${esc(c.slug)}">${esc(c.label)}</a>, ${who}${c.gq ? ` (${grA(grUrl.question(c.gq), "GenRank.com 답")})` : ""}</p><p>${what}</p>${c.ghost?.id === r.id ? `<p>${ghostLine(c.ghost.g)}</p>` : ""}${mapActs(r.name, c.place, r.status, { slug: c.slug, id: r.id })}</li>`;
  }).join("");
  return `<div class="sec"><strong>이번 주 AI가 댄 곳 중 맞지 않는 곳</strong><span>${checked ? `${kstTime(checked)} 확인` : ""}</span></div>
<ul class="flist">${items}</ul>
<p class="note">이름이 같아도 다른 가게일 수 있고, 인허가와 다른 이름을 쓰는 가게도 있어서 '틀렸다'가 아니라 '맞지 않는다'고 적어요. 지역 이름을 누르면 그 질문의 AI별 확인 결과, 가게 이름을 누르면 GenRank.com 가게 페이지가 나와요. ${tag("pub", "행정안전부 인허가 조회서비스: 사업장명, 소재지, 영업상태명, 폐업일자")}</p>`;
}
