// 사실 확인 결과 다음 한 걸음: 결과를 본 사람이 이 화면에서 바로 이어 하는 일과, 다음 주에 다시 열 이유.
// 손님은 지도에서 한 번 더 보고(폐업이면 지도에 알리고) 영업 중으로 확인된 곳을 고른다.
// 사장님은 이번 주 AI들이 이 질문에 가장 많이 링크를 단 곳에 우리 가게 정보를 채우고, 우리 가게 출석부로 이어 간다.
import { isPanel, modelLabel } from "../config.js";
import { addDays, esc, grA, grUrl, md, mdKo, tag } from "../html.js";
import type { Results } from "../genrank.js";
import { namedThisWeek, type FactCheck, type FactRow } from "../factcheck.js";
import { actionText, classify, whereToDo } from "../sources.js";

type Named = ReturnType<typeof namedThisWeek>[number];
const best = (r: { models: { rank: number }[] }) => Math.min(...r.models.map((m) => m.rank));
const byWeight = (a: Named | FactRow, b: Named | FactRow) => b.models.length - a.models.length || best(a) - best(b);

/** 지도 앱에서 이 가게를 바로 연다. 폐업이면 지도 앱 가게 화면의 '정보 수정 제안'에서 폐업을 알릴 수 있다. */
export function mapActs(name: string, place: string, status: FactRow["status"], rep?: { slug: string; id: string }): string {
  if (status === "open" || status === "unknown" || status === "other") return "";
  const q = encodeURIComponent(`${name} ${place}`);
  const closed = status === "closed";
  // 폐업을 알리러 지도를 연 가게는 이 휴대폰이 기억했다가, 다음 측정 뒤 첫 화면에서 AI가 아직 부르는지 보여 준다 (public/app.js, /api/reported)
  const mark = closed && rep ? ` data-rep="${esc(rep.slug)}|${esc(rep.id)}" data-name="${esc(name)}"` : "";
  return `<p class="acts"${mark}><a href="https://map.naver.com/p/search/${q}" target="_blank" rel="noopener nofollow">네이버 지도${closed ? "에서 폐업 알리기" : "에서 찾아보기"}</a><a href="https://www.google.com/maps/search/?api=1&amp;query=${q}" target="_blank" rel="noopener nofollow">구글 지도${closed ? "에서 폐업 수정 제안" : "에서 찾아보기"}</a></p>`;
}

/** 지난주 답과 견줘 새로 나온 곳, 빠진 곳 (가게 id로) */
export function weekDiff(latest: Results, prev?: Results) {
  if (!prev || prev.week_start >= latest.week_start) return undefined;
  const now = namedThisWeek(latest);
  const before = namedThisWeek(prev);
  const had = new Set(before.map((x) => x.id));
  const has = new Set(now.map((x) => x.id));
  return {
    from: prev.week_start,
    added: now.filter((x) => !had.has(x.id)).sort(byWeight),
    dropped: before.filter((x) => !has.has(x.id)).sort(byWeight),
  };
}

/** 이번 주 이 질문에 AI들이 링크를 단 곳을 출처 종류로 묶어 센다 (할 일이 있는 종류만, 많은 순) */
export function topSources(latest: Results) {
  const by = new Map<string, { kind: string; label: string; action: string; count: number; models: Set<string>; hosts: Map<string, number> }>();
  for (const resp of latest.responses.filter((r) => isPanel(r.model_id))) {
    for (const c of resp.citations ?? []) {
      const k = classify(c.domain, c.type);
      if (!k.action) continue;
      const x = by.get(k.kind) ?? { kind: k.kind, label: k.label, action: k.action, count: 0, models: new Set<string>(), hosts: new Map<string, number>() };
      x.count++;
      x.models.add(resp.model_id);
      const h = c.domain.toLowerCase().replace(/^www\./, "");
      x.hosts.set(h, (x.hosts.get(h) ?? 0) + 1);
      by.set(k.kind, x);
    }
  }
  return [...by.values()]
    .map((x) => ({ ...x, host: [...x.hosts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "" }))
    .sort((a, b) => b.models.size - a.models.size || b.count - a.count);
}

const shortAddr = (a: string) => a.split(/\s+/).slice(1, 4).join(" ");

export function nextBlock(o: { slug: string; place: string; label: string; latest: Results; prev?: Results; fc?: FactCheck; slugOf: Map<string, string>; ghosts?: number }): string {
  const { latest, fc, place } = o;
  const [catKey, regionSlug] = o.slug.split("--");
  const week = latest.week_start;
  const src = `/questions/${latest.question.slug}/results`;

  // 손님이면: 영업 중으로 확인된 곳 중 AI 여러 개가 같이 댄 곳
  const picks = (fc?.rows ?? []).filter((r) => r.status === "open").sort(byWeight).slice(0, 3);
  const pickList = picks.map((r) => {
    const link = grA(o.slugOf.has(r.id) ? grUrl.entity(o.slugOf.get(r.id)!) : undefined, esc(r.name));
    const map = `https://map.naver.com/p/search/${encodeURIComponent(`${r.name} ${place}`)}`;
    return `<li><b>${link}</b> AI ${r.models.length}개${r.record?.address ? `, ${esc(shortAddr(r.record.address))}` : ""} <a href="${map}" target="_blank" rel="noopener nofollow">지도</a></li>`;
  }).join("");
  const guest = `<div><h3>손님이면</h3>
<p>가기 전에 지도에서 한 번 더 봐요. 맞지 않는 곳 아래 링크를 누르면 그 가게가 지도에서 바로 열려요. 폐업이면 지도 앱 가게 화면의 '정보 수정 제안'에서 폐업을 알릴 수 있어요.</p>
${pickList ? `<p>영업 중으로 확인된 곳 중 AI 여러 개가 같이 댄 곳:</p><ol class="alts">${pickList}</ol>` : ""}</div>`;

  // 사장님이면: 이번 주 AI들이 가장 많이 링크를 단 곳에 우리 가게 정보 채우기 → 우리 가게 출석부
  const top = topSources(latest)[0];
  const where = top ? whereToDo(top.kind, top.host) : undefined;
  const owner = `<div><h3>사장님이면</h3>
${top ? `<p>이번 주 이 질문에 AI ${top.models.size}개가 <b>${esc(top.label)}</b>에 링크를 ${top.count}번 달았어요. 먼저 할 일: <b>${esc(actionText(top.action, catKey))}</b> ${tag("calc", `${src}: responses[].citations[].domain을 출처 종류로 묶어 센 값`)} ${tag("rule", "src/sources.ts의 출처별 할 일 표")}</p>
${where ? `<a class="btn ghost" href="${esc(where.href)}" target="_blank" rel="noopener">${esc(where.label)}</a>` : ""}` : `<p>이번 주 이 질문의 AI 답엔 할 일로 이어 갈 링크가 없어요.</p>`}
<form class="qfind" action="/find" method="get" autocomplete="off"><input type="hidden" name="region" value="${esc(regionSlug ?? "")}"><input type="hidden" name="category" value="${esc(catKey ?? "")}">
<div class="field"><label for="q-name">우리 가게 이름</label><input id="q-name" name="name" required minlength="2" maxlength="40" placeholder="예) 완플란트"></div>
<button class="btn" type="submit">우리 가게도 이 AI들이 불렀나 보기</button></form></div>`;

  // 다음 주에 다시 볼 이유: 지난주와 달라진 곳, 다음 측정, 캘린더 알림, 보내기
  const d = weekDiff(latest, o.prev);
  const names = (xs: Named[]) => xs.slice(0, 3).map((x) => `${esc(x.name)}(${x.models.map((m) => esc(modelLabel(m.id))).join(", ")})`).join(", ");
  const diff = d ? `<p class="big2"><b>지난주(${md(d.from)})와 견주면 새로 나온 곳 ${d.added.length}곳, 빠진 곳 ${d.dropped.length}곳</b>${d.added.length ? `새로: ${names(d.added)}${d.added.length > 3 ? " 등" : ""}. ` : ""}${d.dropped.length ? `빠짐: ${names(d.dropped)}${d.dropped.length > 3 ? " 등" : ""}. ` : ""}AI 답이 매주 바뀌어서 맞지 않는 곳도 매주 달라져요. ${tag("calc", `${src}?week=${d.from}와 이번 주 responses[].entities[].id 비교`)}</p>` : "";
  const path = `/q/${o.slug}`;
  const cal = `/cal.ics?path=${encodeURIComponent(path)}&name=${encodeURIComponent(o.label)}`;
  const share = fc ? `${latest.question.text}: AI 답에 나온 ${fc.rows.length}곳 중 ${fc.totals.open}곳 영업 중 확인${fc.totals.closed ? `, ${fc.totals.closed}곳은 폐업 기록만` : ""} (AI 출석부)` : `${latest.question.text}: AI가 댄 가게 인허가 확인 (AI 출석부)`;
  return `<div class="sec">이 결과로 바로 할 일</div>
<div class="next">${guest}${owner}</div>
<div class="sec">다음 주에 다시 볼 이유<span>다음 측정 ${md(addDays(week, 7))}</span></div>
${o.ghosts ? `<p class="big2"><b>폐업 기록 뒤에도 AI가 부른 곳 ${o.ghosts}곳, 다음 주에도 부를까?</b>위 도장 줄은 매주 한 칸씩 늘어요. 지도에 폐업을 알렸다면 도장이 끊기는지 여기서 이어서 봐요.</p>` : ""}${diff}<p class="note">GenRank.com은 매주 일요일 새벽 AI 6개에 같은 질문을 해요. 다음 측정은 <b>${mdKo(addDays(week, 7))}</b>이고, 이 화면은 그 답으로 다시 맞춰 봐요.</p>
<div class="again2"><a class="btn ghost" href="${esc(cal)}">캘린더에 일요일 9시 알림</a><button class="btn ghost" type="button" data-share data-text="${esc(share)}">이 결과 보내기</button></div>
<div id="qvisit" data-slug="${esc(o.slug)}" data-label="${esc(o.label)}" data-week="${esc(week)}" hidden></div>`;
}
