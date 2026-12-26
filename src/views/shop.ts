import type { FactCheck, FactRow } from "../factcheck.js";
import { esc, grA, grUrl, layout, md, mdKo, addDays, stamp, dot, tag, tilt, type Source } from "../html.js";
import { sameDoc, sinceSeen, type Row, type SeenChange } from "../ledger.js";
import type { ShopPage } from "../service.js";
import { actionText } from "../sources.js";
import { addrNote } from "./misc.js";
import { seatLedger } from "./seat.js";

const MONTH = (w: string) => Number(w.slice(5, 7));

/** 업종별로 사장님이 확인할 정보 (소개 문장 아래 안내에 씀) */
export function factsFor(slug: string): string {
  if (slug.startsWith("services-health-")) return "영업시간, 진료 과목, 위치";
  if (slug.startsWith("services-beauty-")) return "영업시간, 시술 종류, 가격";
  if (slug.startsWith("places-cafes") || slug.startsWith("places-dining") || slug.startsWith("places-")) return "영업시간, 메뉴, 위치";
  return "영업시간, 위치";
}

export function shopPage(p: ShopPage, seen?: string, facts?: FactCheck): string {
  const L = p.ledger;
  const slug = L.question.slug;
  const resultsPath = `/questions/${slug}/results`;
  const rowsNaming = L.rows.filter((r) => r.namesShops);
  const rowsSilent = L.rows.filter((r) => !r.namesShops);
  const ordered = [...rowsNaming, ...rowsSilent];
  const aliases = (p.entity.aliases ?? []).filter((a) => a !== p.entity.name);
  const next = addDays(L.latestWeek, 7);
  const [catKey, regionSlug] = slug.split("--");
  const grQ = grUrl.question(slug);
  const grE = p.entity.slug ? grUrl.entity(p.entity.slug) : undefined;
  const grC = catKey && regionSlug ? grUrl.category(catKey, regionSlug) : undefined;

  // ① 요약 두 칸
  const head = `<h1 class="shop">${esc(p.entity.name)}</h1>
<p class="meta">${grA(grC, `${esc(p.regionName)} ${esc(p.categoryName)}`)}, 질문 “${grA(grQ, esc(L.question.text))}”${grE ? `<br>${grA(grE, "GenRank.com에서 이 가게 보기")}` : ""}${aliases.length ? `<br>${esc(aliases.slice(0, 3).join(", "))}${aliases.length > 3 ? ` 등` : ""} GenRank가 같은 가게로 묶은 이름 ${aliases.length + 1}개를 하나로 봐요.` : ""}</p>
<div class="two">
<div><b class="r">${L.namedNow}<small> / ${L.denominator}</small></b><p>가게 이름을 대는 AI ${L.denominator}개 중<br>${md(L.latestWeek)}에 이름을 부른 AI</p>${tag("calc", `${resultsPath}?week=${L.latestWeek}: responses[].entities[]에 이 가게 id가 있는 AI 수 / 최근 4주에 entities가 한 번이라도 있었던 AI 수`)}</div>
<div>${L.rank ? `<b>${L.rank.rank}<small>위</small></b><p>GenRank 지역 순위<br>${esc(p.regionName)} ${esc(p.categoryName)}<br>${md(L.rank.week)} 발표, 최근 4주 답 기준</p>${tag("raw", `/entities/${p.entity.id}/overview: regions[] 중 region_slug, category_key가 맞는 rank (question_id ${L.rank.questionId})`)}` : `<b>–</b><p>GenRank 지역 순위에<br>아직 없어요</p>${tag("raw", `/entities/${p.entity.id}/overview: regions[]에 이 지역 업종이 없음`)}`}</div>
</div>
<p class="why">${L.rank ? `<b>${L.rank.rank}위</b>는 GenRank가 최근 4주 동안 이 질문에 나온 AI 답들을 AI마다 가중치를 두어 합쳐 매긴 지역 순위예요(${grA(grC ?? grUrl.home(), `GenRank.com ${esc(p.regionName)} ${esc(p.categoryName)} 순위`)}). ` : ""}<b>도장 숫자</b>는 그 주 그 AI 답 속 순서예요. ${rowsSilent.length ? `${rowsSilent.map((r) => r.label).join(", ")}는 최근 4주 동안 이 질문에 어느 가게 이름도 대지 않고 글에 링크만 달아서, 분모에서 빼고 아래 링크 도장으로 따로 봐요.` : ""}</p>
${p.stale ? `<p class="stale">GenRank에 잠시 연결이 안 돼서 저장해 둔 사본으로 보여 드려요.</p>` : ""}${L.weeksFetched < 4 ? `<p class="stale">GenRank에서 지난 주 결과 일부(${L.weeksFetched}/4주)를 받지 못해서 받은 만큼만 보여 드려요. 잠시 뒤 새로고침하면 채워져요.</p>` : ""}`;

  // ①-2 지난번 본 주 이후 (?seen=, 저장 없이 주소만으로)
  const back = seenBlock(p, seen, next);

  // ② 도장 표
  const weeks = L.weeks;
  const monthRow: string[] = [];
  for (let i = 0; i < weeks.length;) {
    let j = i;
    while (j < weeks.length && MONTH(weeks[j]) === MONTH(weeks[i])) j++;
    monthRow.push(`<th colspan="${j - i}">${MONTH(weeks[i])}월</th>`);
    i = j;
  }
  const dayRow = weeks.map((w) => `<th>${Number(w.slice(8, 10))}</th>`).join("");
  const tableRows = ordered.map((r) => {
    if (!r.namesShops) {
      const cells = r.stamps.map((s) => `<td>${s.link ? `<div class="sq" style="--r:${tilt(s.week + r.modelId)}deg">링크</div>` : ""}</td>`).join("");
      return `<tr><td class="n">${esc(r.label)}<small>링크만</small></td>${cells}<td class="nxc"><div class="nx"></div></td><td class="w4">링크 ${r.links.total}</td></tr>`;
    }
    const cells = r.stamps.map((s) => {
      const inner = s.state === "named" ? stamp(s.rank!, s.week + r.modelId)
        : s.state === "unmeasured" ? `<div class="hatch" role="img" aria-label="측정 안 함"></div>` : dot();
      const link = s.link ? `<div class="sq" style="--r:${tilt(r.modelId + s.week)}deg">링크</div>` : "";
      return `<td>${inner}${link}</td>`;
    }).join("");
    const four = r.four ? `${r.four.trials}번 중 ${r.four.mentions}` : "–";
    return `<tr><td class="n">${esc(r.label)}${r.firstWeek && r.firstWeek !== weeks[0] ? `<small>${md(r.firstWeek)}부터 측정</small>` : ""}</td>${cells}<td class="nxc"><div class="nx"></div></td><td class="w4">${four}</td></tr>`;
  }).join("");
  const ledger = `<div class="sec">AI별 출석부<span>최근 ${weeks.length}주</span></div>
<div class="scroll" data-end><table class="led"><tr class="mo"><th></th>${monthRow.join("")}<th class="nxc" style="text-align:center;color:var(--ink)">다음</th><th class="w4">최근</th></tr>
<tr><th></th>${dayRow}<th class="nxc">${Number(next.slice(8, 10))}</th><th class="w4">4주</th></tr>${tableRows}</table></div>
<div class="legend"><div><div class="st f">1</div>1~3번째</div><div><div class="st">4</div>4번째부터</div><div>${dot()}이름 안 나옴</div><div><div class="hatch"></div>측정 안 함</div><div><div class="sq">링크</div>우리 가게 페이지에 링크</div><div><div class="nx"></div>다음 측정 ${md(next)}</div></div>
<p class="small">이번 주 AI 답 원문과 순서는 ${grA(grQ, "GenRank.com 질문 페이지")}에서도 볼 수 있어요.</p>
<p class="small">도장 ${tag("raw", `${resultsPath}?week= (8주): responses[].entities[]에서 이 가게 id의 rank. 못 받은 주만 /questions/${slug}/history?entity=${p.entity.id}&weeks=8의 points[]`)} 최근 4주 ${tag("raw", `${resultsPath}: cells_4w.cells[] trials, mentions`)} 링크 도장 ${tag("calc", `${resultsPath}?week=: responses[].citations[]의 제목에 가게 이름이 있거나 홈페이지 주소가 같은 링크`)}</p>`;

  // ③ 지난주와 비교
  const changes = rowsNaming.map((r) => `<p><span>${esc(r.label)}</span><span>${changeText(r)}</span></p>`).join("");
  const chg = `<div class="sec">지난주와 비교<span>${md(addDays(L.latestWeek, -7))} → ${md(L.latestWeek)}</span></div><div class="chg">${changes}</div>
<p class="small">${grA(grE ?? grQ, "GenRank.com에서 주별 기록 보기")} ${tag("raw", `${resultsPath}?week=${addDays(L.latestWeek, -7)}과 ?week=${L.latestWeek}의 responses[].entities[].rank`)}</p>`;

  // ④ AI가 소개한 말
  const quotes = L.rows.filter((r) => r.quote).map((r) => `<div class="say"><h4>${esc(r.label)}, ${md(L.latestWeek)}</h4><q>${esc(r.quote)}</q><small>AI 답 원문에서 이 가게가 나온 줄이에요. 틀린 정보(${esc(factsFor(p.ledger.question.slug))})가 있으면 그 AI가 읽은 곳을 고치는 게 먼저예요. ${grA(grQ, "답 전체 보기")} ${tag("raw", `${resultsPath}: responses[].response_text`)}</small></div>`).join("");
  const say = quotes ? `<div class="sec">AI가 우리 가게를 소개한 말<span>${md(L.latestWeek)}</span></div>${quotes}` : "";

  // ⑤ 인허가
  const lic = licenseBlock(p);

  // ⑤-2 내가 올린 글 지켜보기 (했어요 기록)
  const pagePath = `/s/${slug}/${p.entity.id}`;
  // 글 주소를 남기는 순간의 측정 주도 같이 붙여서, 그 주소를 다시 열면 '남긴 뒤로 바뀐 AI'가 맨 위에 나온다
  const hidden = p.mine.map((m) => `<input type="hidden" name="site" value="${esc(m)}">`).join("")
    + `<input type="hidden" name="seen" value="${esc(seen && seen < L.latestWeek ? seen : L.latestWeek)}">`;
  const mineRows = p.mine.map((m) => {
    const hits = L.rows.flatMap((r) => r.ourLinks.filter((l) => sameDoc(l.url, m)).map((l) => `${r.label} ${md(l.week)}`));
    return `<p><b>${esc(m.replace(/^https?:\/\//, "").slice(0, 60))}</b><br>${hits.length ? `AI 링크에 나왔어요: ${esc(hits.join(", "))} <span class="sq" style="display:inline-grid;margin:0 0 0 4px;vertical-align:-4px">링크</span>` : "아직 AI 링크에 안 나왔어요. 반영까지 몇 주 걸릴 수 있어요."}</p>`;
  }).join("");
  const watch = `<div class="lic" id="mine"><h5>내가 올린 글 지켜보기 ${tag("calc", `${resultsPath}?week= (4주): responses[].citations[].url이 남긴 주소와 같은지`)}</h5>
${mineRows || `<p>아래 할 일을 하고 글 주소를 남기면, 최근 4주와 다음 측정부터 AI 답 링크에 그 글이 나왔는지 도장으로 알려 줘요. 남긴 뒤 바뀐 주소를 저장해 두면 다음 주에 '남긴 뒤로 바뀐 AI'가 맨 위에 나와요. 주소는 저장하지 않고 이 화면 주소에만 붙어요.</p>`}
${p.mine.length < 3 ? `<form action="${esc(pagePath)}" method="get" class="field opt" style="border:0;padding-left:0">${hidden}<label for="f-mine">했어요: 올린 글이나 홈페이지 주소</label><input id="f-mine" name="site" type="url" required placeholder="https://blog.naver.com/..." maxlength="200"><button class="btn ghost" type="submit">이 주소 지켜보기</button></form>` : ""}</div>`;

  // ⑤-3 다음 주에 다시 보기: 캘린더 알림과 비교 주소 (계정, 저장 없음)
  const siteQs = p.mine.map((m) => `&site=${encodeURIComponent(m)}`).join("");
  const againHref = `${pagePath}?seen=${L.latestWeek}${siteQs}`;
  const calHref = `/cal.ics?path=${encodeURIComponent(pagePath)}&name=${encodeURIComponent(p.entity.name.slice(0, 40))}`;
  const again = `<div class="lic" id="again"><h5>다음 주에 다시 보기</h5>
<p>GenRank 측정은 매주 일요일 새벽에 끝나요. 다음 도장은 <b>${mdKo(next)}</b>에 찍혀요.</p>
<a class="btn ghost" href="${esc(calHref)}">캘린더에 일요일 아침 9시 알림 넣기</a>
<p><a href="${esc(againHref)}">이 주소</a>로 다시 열면 오늘 본 ${md(L.latestWeek)}과 비교해서 바뀐 AI부터 보여 줘요. 이 휴대폰에서 다시 열면 지난번 본 주를 기억해 비교 링크를 띄워요. 그 기록은 이 브라우저에만 남아요.</p></div>
<div id="visit" data-key="${esc(slug + "/" + p.entity.id)}" data-week="${esc(L.latestWeek)}" hidden></div>`;

  // ⑥ 처방: 안 불러 준 AI마다
  const absent = L.rows.filter((r) => !r.now.named);
  const fmap = new Map((facts?.week === L.latestWeek ? facts.rows : []).map((x) => [x.name, x]));
  const rx = absent.map((r, i) => rxBlock(r, p.entity.name, slug, i === 0, fmap, p.regionName)).join("");
  const rxSec = absent.length ? `<div class="sec">안 불러 준 AI가 읽은 곳<span>최근 4주 링크</span></div>
<p class="why">원인을 단정하지는 않아요. 이 AI가 이 질문에 답하면서 <b>링크를 단 곳</b>을 세어 보여 주고(${grA(grQ, "GenRank.com 질문 페이지")}의 인용 출처), 거기에 우리 가게 정보가 있는지 확인할 일을 적었어요.</p>${rx}` : "";

  // ⑦ 영수증
  const rcpt = `<div class="rcpt"><h5>이 숫자 확인</h5>
<div class="ln"><b>GenRank API v2</b> 이 화면을 만든 호출이에요. 키는 서버에만 있어요.${p.receipts.map((r) => `<code>GET ${esc(r.path)}${r.generatedAt ? ` (생성 ${esc(r.generatedAt.slice(0, 16).replace("T", " "))} UTC)` : ""}</code>`).join("")}</div>
${p.license.state !== "skipped" ? `<div class="ln"><b>공공데이터포털</b> 행정안전부 인허가 조회${p.license.receipt.slice(0, 4).map((u) => `<code>GET ${esc(u)}</code>`).join("")}</div>` : ""}
<div class="ln"><b>계산 규칙</b> 분모, 링크 도장, 출처 종류를 정하는 코드는 <a href="https://github.com/qrioman3-blip/ai-chulseokbu/blob/main/src/ledger.ts" rel="noopener">src/ledger.ts</a>, <a href="https://github.com/qrioman3-blip/ai-chulseokbu/blob/main/src/sources.ts" rel="noopener">src/sources.ts</a>에 있어요.</div></div>`;

  // 지난번 본 주가 바로 지난주면 '지난주와 비교'와 같은 내용이라 위 상자 하나만 둔다
  const chgOrNot = seen && seen === addDays(L.latestWeek, -7) ? "" : chg;
  // ⑤-1 같은 자리: 이 주소에서 문 닫은 옛 가게를 AI가 아직 부르는지 (옛 가게가 있을 때만)
  const seat = p.seat && p.seat.seat && p.seat.before.length
    ? seatLedger({ ...p.seat, myName: p.entity.name, place: p.regionName, category: p.categoryName, questionSrc: resultsPath, slug }) : "";
  const body = `<div class="cols"><section>${head}${back}${ledger}${chgOrNot}${say}${seat}${lic}</section><section>${rxSec}${watch}${again}${rcpt}</section></div>`;
  const desc = `${p.entity.name}: ${md(L.latestWeek)} 측정에서 가게 이름을 대는 AI ${L.denominator}개 중 ${L.namedNow}개가 불렀어요.${L.rank ? ` GenRank ${p.regionName} ${p.categoryName} ${L.rank.rank}위.` : ""}`;
  const sources: Source[] = [
    ...(grE ? [{ href: grE, label: "가게 페이지" }] : []),
    { href: grQ, label: "질문 페이지" },
    ...(grC ? [{ href: grC, label: "업종 순위 페이지" }] : []),
  ];
  return layout({ title: `${p.entity.name} AI 출석부`, description: desc, week: L.latestWeek, body, canonical: `/s/${slug}/${p.entity.id}`, sources,
    ogImage: `/og/s/${slug}/${p.entity.id}.png?w=${L.latestWeek}` });
}

function seenText(c: SeenChange, seen: string): string {
  const a = md(seen);
  switch (c.kind) {
    case "new": return `${a}엔 안 부름 → 이번 주 ${c.to.rank}번째`;
    case "lost": return `${a} ${c.from.rank}번째 → 이번 주 안 부름`;
    case "up": return `${c.from.rank} → ${c.to.rank}번째, 앞으로`;
    case "down": return `${c.from.rank} → ${c.to.rank}번째, 뒤로`;
    case "same": return `${c.to.rank}번째 그대로`;
    case "unknown": return "그 주엔 측정 안 함";
    default: return "두 주 다 안 부름";
  }
}

/** ?seen= 이 있을 때 맨 위에: 지난번 본 주 이후 바뀐 AI부터 */
function seenBlock(p: ShopPage, seen: string | undefined, next: string): string {
  // 이 휴대폰이 기억한 지난번 주로 가는 링크 자리 (public/app.js가 채움)
  const slot = `<p class="back" id="back" hidden></p>`;
  if (!seen) return slot;
  const L = p.ledger;
  if (seen === L.latestWeek) return `<div class="lic seen"><h5>이 화면 주소를 저장해 두세요</h5><p>${md(seen)} 측정이 가장 최근이에요. ${mdKo(next)} 측정 뒤 이 주소를 다시 열면 그 사이 바뀐 AI가 여기 먼저 나와요.</p></div>`;
  const s = sinceSeen(L, seen);
  if (!s.inWindow) return `<div class="lic seen"><h5>지난번 본 주를 비교할 수 없어요</h5><p>${esc(seen)}은 출석부 ${L.weeks.length}주(${md(L.weeks[0])}~${md(L.latestWeek)}) 밖이에요. 아래 출석부에서 최근 ${L.weeks.length}주를 보세요.</p></div>`;
  const before = s.rows.filter((r) => r.from.state === "named").length;
  const after = s.rows.filter((r) => r.to.state === "named").length;
  const moved = s.rows.filter((r) => r.kind !== "same" && r.kind !== "none");
  const order = [...moved, ...s.rows.filter((r) => !moved.includes(r))];
  const lines = order.map((r) => `<p><span>${esc(r.label)}</span><span>${seenText(r, seen)}</span></p>`).join("");
  return `<div class="lic seen"><h5>지난번 본 ${md(seen)} 이후 ${tag("calc", `/questions/${L.question.slug}/results?week=${seen}과 ?week=${L.latestWeek}의 responses[].entities[] (AI마다 이 가게 id와 rank)`)}</h5>
<p>이름을 부른 AI <b>${before}개 → ${after}개</b>${moved.length ? `, 바뀐 AI ${moved.length}개` : ", 바뀐 AI 없음"}</p><div class="chg">${lines}</div></div>`;
}

function changeText(r: Row): string {
  switch (r.change) {
    case "new": return `새로 부름, ${r.now.rank}번째`;
    case "lost": return `이번 주엔 안 부름 (지난주 ${r.prev.rank}번째)`;
    case "up": return `${r.prev.rank} → ${r.now.rank}번째, 앞으로`;
    case "down": return `${r.prev.rank} → ${r.now.rank}번째, 뒤로`;
    case "same": return `${r.now.rank}번째 그대로`;
    case "unknown": return r.now.named ? `${r.now.rank}번째 (지난주 자료 못 받음)` : "이번 주 안 부름 (지난주 자료 못 받음)";
    default: return "두 주 다 안 부름";
  }
}

/** 대신 부른 곳 옆에 붙이는 인허가 확인 결과 (영업 중이 아닌 것만) */
function factNote(f: FactRow | undefined, place: string): string {
  if (!f) return "";
  if (f.status === "closed") return ` <span class="fs closed">폐업 기록만</span>`;
  if (f.status === "elsewhere") return ` <span class="fs elsewhere">${esc(place)} 인허가에 없는 이름</span>`;
  if (f.status === "none") return ` <span class="fs none">인허가 자료에 없음</span>`;
  return "";
}

function rxBlock(r: Row, shop: string, slug: string, open = false, facts = new Map<string, FactRow>(), place = ""): string {
  const groups = r.links.groups.filter((g) => g.kind !== "genrank");
  const top = groups.find((g) => g.action);
  const shown = groups.slice(0, 5);
  // 다섯 줄 밖과 GenRank.com 자체 링크는 한 줄로 묶어 합계가 위 숫자와 맞게
  const rest = r.links.total - shown.reduce((a, g) => a + g.count, 0);
  const hasGr = r.links.groups.some((g) => g.kind === "genrank");
  const lines = shown.map((g) =>
    `<p><span>${esc(g.label)} <em>${esc(g.domains.slice(0, 2).join(", "))}</em></span><strong>${g.count}개</strong></p>`).join("")
    + (rest > 0 ? `<p><span>그 밖${hasGr ? " <em>GenRank.com 포함</em>" : ""}</span><strong>${rest}개</strong></p>` : "");
  const ex = (top ?? groups[0])?.examples.slice(0, 2).map((e) => `<a href="${esc(e.url)}" rel="noopener nofollow" target="_blank">${esc(e.title)}</a>`).join("") ?? "";
  const status = r.namesShops ? (r.four && r.four.mentions ? `최근 4주 ${r.four.mentions}번 부름` : "최근 4주 0번") : "가게 이름 안 댐";
  const odd = r.instead.some((x) => factNote(facts.get(x.name), place));
  const inst = r.instead.length ? `<p class="inst">이번 주 대신 부른 곳: ${r.instead.map((x) => `<b>${grA(x.slug ? grUrl.entity(x.slug) : undefined, esc(x.name))}</b> ${x.rank}번째${factNote(facts.get(x.name), place)}`).join(", ")}${odd ? ` <a href="/q/${esc(slug)}">인허가 확인 보기</a> ${tag("pub", "행정안전부 인허가 조회서비스: 사업장명, 영업상태명")}` : ""}</p>` : "";
  return `<details class="rx"${open ? " open" : ""}><summary><b>${esc(r.label)}</b><span>${status}</span></summary>
<p class="what">최근 4주 이 질문에 단 링크 ${r.links.total}개(서로 다른 글 ${r.links.distinct}개) ${tag("raw", `/questions/${slug}/results?week= (4주): responses[].citations[] url, domain, type`)} ${tag("grp", "도메인을 src/sources.ts 표로 묶음")}</p>
<div class="dl">${lines || `<p><span>링크 없음</span><strong>0개</strong></p>`}</div>
${top ? `<div class="todo">${esc(actionText(top.action, slug.split("--")[0]))}<small>${esc(top.check)}</small></div><p class="small">${tag("rule", "src/sources.ts의 출처별 할 일 표")}</p>` : ""}
${ex ? `<div class="exs">${ex}</div>` : ""}${inst}</details>`;
}

function licenseBlock(p: ShopPage): string {
  const L = p.license;
  if (L.state === "skipped") return `<div class="lic"><h5>가게 확인 <span class="small">공공데이터</span></h5><p>${esc(L.reason)}</p></div>`;
  if (L.state === "failed") return `<div class="lic"><h5>가게 확인 ${tag("pub", "행정안전부 지방행정 인허가 조회서비스")}</h5><p>${esc(L.reason)}. 출석부 숫자는 그대로 맞아요.</p></div>`;
  const b = L.best;
  const others = L.others.length ? `<details><summary>같은 이름 다른 곳 ${L.others.length}곳</summary>${L.others.slice(0, 6).map((o) => `<p>${esc(o.name)}, ${esc(shortAddr(o.roadAddress || o.lotAddress))}, ${esc(o.status)}</p>`).join("")}</details>` : "";
  const closed = L.closedSameName.length ? `<p class="warn">같은 지역에 같은 이름으로 폐업한 기록이 ${L.closedSameName.length}건 있어요 (${L.closedSameName.slice(0, 2).map((c) => `${esc(c.name)} ${esc(c.closedOn)} 폐업`).join(", ")}). AI가 옛 가게 정보를 섞어 말할 수 있어요.</p>` : "";
  return `<div class="lic"><h5>가게 확인 ${tag("pub", "행정안전부 지방행정 인허가 조회서비스: BPLC_NM, ROAD_NM_ADDR, SALS_STTS_NM, LCPMT_YMD")}</h5>
${b ? `<p><b>${esc(b.name)}</b> ${esc(b.status)}${b.detailStatus && b.detailStatus !== b.status ? `(${esc(b.detailStatus)})` : ""}<br>${esc(b.roadAddress || b.lotAddress)}<br>인허가 ${esc(b.licensedOn)}, ${esc(b.service)} ${esc(b.kind)}</p>${addrNote(b.roadAddress || b.lotAddress) ? `<p class="small">${addrNote(b.roadAddress || b.lotAddress).trim()}</p>` : ""}` : `<p>인허가 자료에서 이 이름의 영업 중인 가게를 찾지 못했어요. 등록 이름이 다를 수 있어요.</p>`}
${closed}${others}${L.fromCopy && L.checkedAt ? `<p class="small">공공데이터포털이 지금 응답하지 않아서 ${md(L.checkedAt.slice(0, 10))}에 확인한 자료를 보여 드려요.</p>` : ""}</div>`;
}

function shortAddr(a: string) {
  return a.replace(/^(전남광주통합특별시|광주광역시|부산광역시|서울특별시|제주특별자치도|[가-힣]+(도|시))\s/, "").split(",")[0];
}

export { mdKo };
