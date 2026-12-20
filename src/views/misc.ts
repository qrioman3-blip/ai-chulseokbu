import { esc, layout, md, tag } from "../html.js";
import { actionText, classify } from "../sources.js";
import type { loadZero } from "../service.js";
import { MODELS, isPanel } from "../config.js";

type Zero = Exclude<Awaited<ReturnType<typeof loadZero>>, { error: string }>;

/** GenRank 답에 한 번도 안 나온 가게: 이 질문에서 AI들이 읽은 곳 체크리스트 */
export function zeroPage(z: Zero, slug: string): string {
  const latest = z.weeks.results[0];
  const gateN = z.gate?.q?.gate?.entities;
  // 4주 링크를 출처 종류별로, AI별로 모은다
  const kinds = new Map<string, { label: string; action: string; check: string; total: number; byModel: Map<string, number>; domains: Set<string> }>();
  for (const r of z.weeks.results) for (const resp of r.responses.filter((x) => isPanel(x.model_id))) {
    const seen = new Set<string>();
    for (const c of resp.citations) {
      if (seen.has(c.url)) continue;
      seen.add(c.url);
      const k = classify(c.domain, c.type);
      if (!k.action || k.kind === "genrank") continue;
      const x = kinds.get(k.kind) ?? { label: k.label, action: actionText(k.action, slug.split("--")[0]), check: k.check, total: 0, byModel: new Map(), domains: new Set() };
      x.total++;
      x.byModel.set(resp.model_id, (x.byModel.get(resp.model_id) ?? 0) + 1);
      x.domains.add(c.domain);
      kinds.set(k.kind, x);
    }
  }
  const list = [...kinds.values()].sort((a, b) => b.total - a.total).slice(0, 6);
  const label = (id: string) => MODELS.find((m) => m.id === id)?.label ?? id;
  const items = list.map((k, i) => {
    const who = [...k.byModel.entries()].sort((a, b) => b[1] - a[1]).map(([m, n]) => `${label(m)} ${n}`).join(", ");
    return `<div class="chk" data-todo="${esc(k.action)}"><div class="t"><b>${esc(k.label)}</b><span class="small">${k.total}개</span></div>
<p class="w">${esc(who)} <span class="small">(${esc([...k.domains].slice(0, 2).join(", "))})</span></p>
<fieldset class="yn"><legend class="vh">${esc(k.label)}에 우리 가게 정보가 있나요</legend>
<label><input type="radio" name="k${i}" value="yes"><span>있어요</span></label><label><input type="radio" name="k${i}" value="no"><span>없어요</span></label><label><input type="radio" name="k${i}" value="unk"><span>모르겠어요</span></label></fieldset></div>`;
  }).join("");
  const lic = z.license;
  const licLine = lic.state === "ok" && lic.best
    ? `<p class="note">인허가 자료에서는 <b>${esc(lic.best.name)}</b>(${esc(lic.best.roadAddress || lic.best.lotAddress)}, ${esc(lic.best.status)})를 찾았어요. ${tag("pub", "행정안전부 지방행정 인허가 조회서비스")} 가게는 있는데 AI 답에는 아직 안 나온 거예요.</p>`
    : lic.state === "ok" ? `<p class="note">인허가 자료에서도 이 이름은 못 찾았어요. 등록 이름이 다르면 그 이름으로도 찾아보세요.</p>` : "";
  const body = `<section class="col">
<div class="shop">${esc(z.name)}</div>
<p class="meta">${esc(z.regionName)} ${esc(z.categoryName)}, 질문 “${esc(latest.question.text)}”</p>
<p class="zero">0<small>번</small></p>
<p class="note">${gateN != null ? `GenRank가 최근 4주 이 질문의 AI 답에서 센 ${esc(z.regionName)} ${esc(z.categoryName)} ${gateN}곳` : `최근 4주 AI 답에 나온 ${esc(z.regionName)} ${esc(z.categoryName)} ${z.entitiesSeen}곳`} 중에 이 이름은 없어요. ${tag("raw", `/categories/{key}/questions?region_id: gate.entities, /questions/${slug}/results 4주 entities`)} 0번이라고 단정하지 않고, GenRank가 측정한 답 안에서만 말해요.</p>
${licLine}
<div class="sec">AI가 이 동네 ${esc(z.categoryName)}를 고를 때 읽은 곳<span>최근 4주 링크</span></div>
<p class="why">링크가 많이 달린 곳부터예요. 우리 가게 정보가 거기 있는지 골라 주면 이번 주 할 일을 정리해 드려요. ${tag("grp", "도메인을 src/sources.ts 표로 묶음")}</p>
${items}
<div class="sum" id="sum" hidden><b>이번 주 할 일</b><ol></ol></div>
<a class="btn ghost" href="/" style="margin-top:18px">다른 가게 찾기</a></section>`;
  return layout({ title: `${z.name}: AI 답에 아직 안 나온 가게`, description: `${z.regionName} ${z.categoryName}에서 AI가 읽은 곳과 할 일`, week: latest.week_start, body, noindex: true });
}

export function pickPage(name: string, slug: string, matches: { id: string; name: string; exact?: boolean }[], week?: string, qs = "", noneHref = "/"): string {
  const shown = matches.slice(0, 20);
  const more = matches.length - shown.length;
  const body = `<section class="col"><h1>어느 가게예요?</h1><p class="lead">“${esc(name)}”와 ${matches.some((m) => m.exact) ? "같거나 " : ""}비슷한 이름이 ${matches.length}곳 있어요.${more > 0 ? ` 앞의 ${shown.length}곳만 보여 드려요. 이름을 더 길게 적으면 좁혀져요.` : ""}</p>
<div class="pick">${shown.map((m) => `<a href="/s/${esc(slug)}/${esc(m.id)}${qs ? "?" + esc(qs) : ""}">${esc(m.name)}<span>출석부 보기</span></a>`).join("")}</div>
<a class="btn" href="${esc(noneHref)}" style="margin-top:18px">여기에 우리 가게가 없어요</a>
<a class="btn ghost" href="/" style="margin-top:10px">다시 찾기</a></section>`;
  return layout({ title: "가게 고르기 | AI 출석부", description: "비슷한 이름 고르기", week, body, noindex: true });
}

export function statePage(title: string, text: string, opts: { status?: number; week?: string | null; links?: { href: string; label: string }[] } = {}): string {
  const body = `<section class="col"><div class="state"><h2>${esc(title)}</h2><p>${text}</p></div>
${opts.links?.length ? `<div class="pick">${opts.links.map((l) => `<a href="${esc(l.href)}">${esc(l.label)}<span>보기</span></a>`).join("")}</div>` : ""}
<a class="btn ghost" href="/" style="margin-top:18px">처음으로</a></section>`;
  return layout({ title: `${title} | AI 출석부`, description: title, week: opts.week, body, noindex: true });
}

export { md };
