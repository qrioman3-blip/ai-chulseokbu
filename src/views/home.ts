import { DEMOS, MODELS, modelLabel } from "../config.js";
import { dot, esc, ga, grA, grUrl, layout, md, mdKo, addDays, stamp, tag, type Source } from "../html.js";
import type { Results } from "../genrank.js";
import { questionSpread } from "../ledger.js";
import type { Ctx } from "../service.js";
import { regionLabel } from "../service.js";
import type { FactCheck } from "../factcheck.js";
import { factHeadline, kstTime } from "./facts.js";

export function homePage(ctx: Ctx, demo: Results | undefined, demoSlug: string, pre?: { region: string; category: string }, facts?: FactCheck): string {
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
    const dr = ctx.regions.find((x) => x.slug === d0.region);
    evidence = evidenceBlock(demo, sp, d0.entity) + factBlock(demoSlug, demo, facts, dr ? regionLabel(ctx, dr) : "");
  }

  const body = `<div class="cols"><section class="col">
<h1>AI 6개가 우리 가게<br>이름을 부르나요?</h1>
<p class="lead">손님이 <b>“${grA(demo ? grUrl.question(demo.question.slug) : undefined, esc(demo?.question.text ?? "광주 치과 추천해 줘"), "gr q")}”</b>라고 물으면 네이버 AI 브리핑, 네이버 AI탭, ChatGPT, Claude, Gemini, 구글 AI 개요가 저마다 다른 가게를 댑니다. 업종 순위표와 달리, <b>우리 가게 하나</b>를 AI별로 매주 출석 도장으로 따라가고, 안 불러 준 AI가 무엇을 읽었는지 보여 줘요.</p>
${example}
<form class="find" action="/find" method="get" autocomplete="off">
<div class="field"><label for="f-region">지역</label><select id="f-region" name="region">${regionOpts}</select></div>
<div class="field"><label for="f-cat">업종</label><select id="f-cat" name="category">${catOpts}</select></div>
<div class="field"><label for="f-name">가게 이름</label><input id="f-name" name="name" required minlength="2" maxlength="40" placeholder="예) 완플란트" aria-autocomplete="list" aria-controls="f-sugg"></div>
<ul class="sugg" id="f-sugg" role="listbox" hidden></ul>
<div class="field opt"><label for="f-site">홈페이지나 블로그 주소 (선택)</label><input id="f-site" name="site" type="url" inputmode="url" placeholder="https://" maxlength="200"><p class="hint">AI 답의 링크가 우리 글인지 맞춰 볼 때 써요. 저장하지 않아요.</p></div>
<button class="btn" type="submit">우리 가게 출석부 보기</button>
</form>
<div class="chips">예시로 보기 ${DEMOS.map((x) => `<a href="/s/${esc(x.category)}--${esc(x.region)}/${esc(x.entity)}">${esc(x.note)}</a>`).join("")}</div>
<p class="diff">GenRank가 매주 일요일 새벽 AI 6개에 같은 질문을 해요. ${week ? `지금 보이는 건 <b>${mdKo(week)}</b> 측정, 다음 측정은 <b>${mdKo(addDays(week, 7))}</b>.` : ""} 숫자 옆 표시를 누르면 어느 API 어느 칸에서 왔는지 보여요.</p>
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
    title: "AI 출석부: 우리 가게, AI 6개가 이름을 부르나요?",
    description: "동네 가게 사장님용. GenRank.com 데이터로 AI 6개가 우리 가게를 추천했는지 주마다 도장으로 보고, 안 불러 준 AI가 읽은 곳과 할 일을 알려 줘요.",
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
  return `<div class="sec">${grA(grUrl.question(r.question.slug), label)}, 같은 질문에 다른 답<span>${md(r.week_start)} 측정</span></div>
<p class="big1">AI 답에 이름이 나온 곳 ${sp.total}곳 중<b>${sp.one}곳은 AI 한 개에서만</b>나왔어요. ${sp.threePlus ? `AI 세 개 이상이 같이 부른 곳은 ${sp.threePlus}곳이에요.` : "AI 세 개 이상이 같이 부른 곳은 없어요."}${sp.platforms.length ? ` ${esc(sp.platforms.join(", "))}처럼 가게가 아닌 서비스 이름은 빼고 셌어요.` : ""} ${tag("calc", `/questions/${r.question.slug}/results: responses[].entities[]를 entity id로 묶어 센 값 (예약·지도 서비스 이름 제외)`)}</p>
<div class="legend"><div><div class="st f">1</div>그 AI 답에서 1~3번째</div><div><div class="st">4</div>4번째부터</div><div>${dot()}이름 안 나옴</div></div>
<div class="scroll"><table class="t1" style="margin-top:8px"><tr><th>가게</th>${head}</tr>${body}</table></div>
<p class="note">AI 두 개 이상에서 나온 곳과, AI마다 첫 번째로 부른 곳이에요. 가게 이름을 누르면 GenRank.com 가게 페이지, 위 제목을 누르면 ${grA(grUrl.question(r.question.slug), "GenRank.com 질문 페이지")}로 가요.${silent.length ? ` ${silent.map((m) => m.label).join(", ")}는 이 질문에 가게 이름 없이 글만 요약했어요.` : ""} ${tag("raw", `/questions/${r.question.slug}/results: responses[].entities[].rank`)}</p>
${rest > 0 ? `<details><summary>나머지 ${rest}곳 보기</summary><p class="note">${others}</p></details>` : ""}`;
}

/** 예시 질문 사실 확인 요약: AI가 댄 가게가 인허가 자료에서 영업 중인지 */
function factBlock(slug: string, r: Results, fc: FactCheck | undefined, place: string): string {
  const odd = fc?.rows.filter((x) => x.status !== "open" && x.status !== "unknown") ?? [];
  const ex = odd[0]
    ? ` 예) ${ga(odd[0].models.map((m) => modelLabel(m.id)).join(", "))} 댄 <b>${esc(odd[0].name)}</b>${odd[0].status === "elsewhere" ? `: 같은 이름은 ${esc(odd[0].where ?? "")}에만 있어요` : odd[0].status === "closed" ? ": 폐업 기록만 있어요" : ""}.`
    : "";
  return `<div class="sec">AI가 추천한 곳, 실제로 문을 열었을까?<span>${fc ? `${kstTime(fc.checkedAt)} 확인` : md(r.week_start) + " 측정"}</span></div>
<p class="note">${fc ? `${factHeadline(fc, place)}${ex}` : "이번 주 AI 답에 나온 가게를 행정안전부 인허가 자료와 맞춰 보는 중이에요."} ${tag("pub", "행정안전부 인허가 조회서비스: 사업장명, 영업상태명")}</p>
<a class="btn ghost" href="/q/${esc(slug)}">AI가 댄 가게 사실 확인 보기</a>`;
}
