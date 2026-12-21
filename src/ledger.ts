// 출석부 계산. 입력은 GenRank 응답 그대로, 출력은 화면에 찍을 숫자. 여기서 만든 숫자는
// 화면에 [출석부 계산]으로, 응답에 있던 숫자는 [GenRank 숫자]로 표시한다.
import { MODELS, isPanel } from "./config.js";
import type { Citation, Entity, History, Overview, Results } from "./genrank.js";
import { categoryWord, classify, hostOf, isOtherShopPage, OTHER_SHOP, OUR_SITE, type SourceKind } from "./sources.js";
import { isPlatformName, mentionsShop } from "./names.js";

export type Stamp = { week: string; state: "named" | "not" | "unmeasured"; rank?: number; link?: boolean };
export type LinkGroup = SourceKind & { type: string; count: number; distinct: number; domains: string[]; examples: { title: string; url: string }[] };
export type Row = {
  modelId: string;
  label: string;
  namesShops: boolean; // 이 질문에서 최근 4주에 가게 이름을 한 번이라도 댔나
  firstWeek?: string; // 처음 측정된 주 (빗금 설명)
  stamps: Stamp[]; // 오래된 주 → 최근 주
  now: { named: boolean; rank?: number };
  prev: { named: boolean; rank?: number };
  change: "new" | "lost" | "up" | "down" | "same" | "none" | "unknown";
  four: { trials: number; mentions: number; meanRank: number | null } | null;
  links: { total: number; distinct: number; groups: LinkGroup[] };
  ourLinks: { week: string; url: string; title: string }[];
  quote?: string;
  instead: { name: string; rank: number; slug?: string }[];
};

export type Ledger = {
  question: { slug: string; text: string; id: string };
  latestWeek: string;
  measuredAt?: string | null;
  weeks: string[];
  rows: Row[];
  denominator: number;
  namedNow: number;
  rank?: { rank: number; score: number; week: string; questionId: string };
  fourWeekFrom?: string;
  fourWeekTo?: string;
  /** 받은 주 결과 수 (4보다 작으면 링크·변화가 일부만) */
  weeksFetched: number;
  /** 도장용으로 받은 주 수 (최대 8) */
  stampWeeksFetched: number;
  hasHistory: boolean;
};

function addWeek(ymd: string, days: number): string {
  const d = new Date(ymd + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 응답마다 같은 주소는 한 번만 센다 */
function uniqueCitations(cs: Citation[]): Citation[] {
  const seen = new Set<string>();
  return cs.filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)));
}

export function shopNames(entity: Entity): string[] {
  return [...new Set([entity.name, ...(entity.aliases ?? [])])];
}

/** 사장님이 남긴 글 주소와 같은 글인가 (쿼리·끝 슬래시·m. 차이는 무시) */
export function sameDoc(a: string, b: string): boolean {
  const n = (u: string) => {
    try {
      const x = new URL(u);
      return (x.hostname.replace(/^(www|m)\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase();
    } catch {
      return u.toLowerCase();
    }
  };
  return n(a) === n(b);
}

/** 링크가 우리 가게 것인가: 홈페이지 주소가 같거나, 남긴 글 주소와 같거나, 제목에 가게 이름이 있거나 */
export function isOurLink(c: Citation, names: string[], website?: string | null, mine: string[] = []): boolean {
  const site = website ? hostOf(website) : "";
  if (site && hostOf(c.url) === site) return true;
  if (mine.some((m) => sameDoc(m, c.url))) return true;
  return mentionsShop(c.title, names);
}

/** 답 글에서 이 가게를 소개한 말 한 줄을 뽑는다. 표 줄보다 문장을, 이름만 있는 제목 줄이면 다음 줄을 쓴다. */
export function quoteFor(text: string | null, names: string[]): string | undefined {
  if (!text) return undefined;
  const lines = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\d+\]/g, "")
    .split(/\n+/)
    .map((l) => l.replace(/^[\s#>*\-•]+/, "").replace(/\*\*/g, "").trim())
    .filter(Boolean);
  type C = { text: string; score: number };
  const cands: C[] = [];
  lines.forEach((line, i) => {
    if (!mentionsShop(line, names)) return;
    if (line.includes("|")) {
      // 표 한 줄이면 위쪽 머리 줄과 짝지어 "분위기: 빈티지" 식으로 (머리 줄이 없으면 쓰지 않는다)
      const cells = line.split("|").map((x) => x.trim()).filter(Boolean);
      const head = lines.slice(0, i).reverse().find((l) => l.includes("|") && !/^[\s|:\-]+$/.test(l) && !mentionsShop(l, names));
      const heads = head?.split("|").map((x) => x.trim()).filter(Boolean);
      if (heads && heads.length === cells.length) {
        const pairs = cells.map((c, k) => (mentionsShop(c, names) ? "" : `${heads[k]}: ${c}`)).filter(Boolean);
        if (pairs.length) cands.push({ text: pairs.join(", "), score: 2 });
      }
      return;
    }
    const colon = line.indexOf(":");
    const after = colon >= 0 ? line.slice(colon + 1).trim() : "";
    if (after.length >= 15) {
      cands.push({ text: after, score: 4 });
      return;
    }
    const rest = names.reduce((t, n) => t.replace(n, ""), line).replace(/\(.*?\)/g, "").trim();
    if (rest.length >= 15) {
      cands.push({ text: line, score: 3 });
      return;
    }
    for (const next of lines.slice(i + 1, i + 3)) {
      if (next.length >= 20 && !next.includes("|")) {
        cands.push({ text: next, score: 3 });
        break;
      }
    }
  });
  if (!cands.length) return undefined;
  for (const c of cands) if (/(다|요)[.!]?$/.test(c.text)) c.score += 1;
  const best = cands.sort((a, b) => b.score - a.score)[0].text;
  return best.length > 180 ? best.slice(0, 178) + "…" : best;
}

export function buildLedger(input: {
  results: Results[]; // 최근 주 먼저, 최대 4주 (링크, 비교, 처방은 이 4주로)
  /** 5~8주 전 결과. 도장 8칸을 채울 때만 쓴다 */
  older?: Results[];
  history?: History;
  overview?: Overview;
  entity: Entity;
  regionSlug: string;
  categoryKey: string;
  /** 사장님이 남긴 글·홈페이지 주소 (최대 3개, 저장하지 않음) */
  mine?: string[];
}): Ledger {
  const { results, history, overview, entity } = input;
  const mine = input.mine ?? [];
  const latest = results[0];
  const names = shopNames(entity);
  const website = overview?.entity.website ?? entity.website;

  // 도장은 늘 최근 8주. 그 주 결과를 받았으면 결과가 기준, 못 받았으면 history, 둘 다 없으면 측정 안 함
  const weeks = Array.from({ length: 8 }, (_, i) => addWeek(latest.week_start, -7 * (7 - i)));
  const allResults = [...results, ...(input.older ?? [])];

  // 이 질문에서 가게 이름을 대는 AI (받은 주 중 한 번이라도 entities가 있었나)
  const naming = new Set<string>();
  for (const r of results) for (const resp of r.responses) if (resp.entities.length && isPanel(resp.model_id)) naming.add(resp.model_id);

  const cells = latest.cells_4w?.cells.filter((c) => c.entity_id === entity.id) ?? [];
  // 질문 답에 나온 다른 가게 이름: 링크가 그 가게 글인지 볼 때
  const otherNames = [...new Set(results.flatMap((r) => r.responses.flatMap((x) => x.entities))
    .filter((e) => e.id !== entity.id && !isPlatformName(e.name)).map((e) => e.name))];
  const word = categoryWord(input.categoryKey);
  const kindOf = (c: Citation, ours: boolean): SourceKind => {
    if (ours && website && hostOf(c.url) === hostOf(website)) return OUR_SITE;
    const k = classify(c.domain, c.type);
    return !ours && isOtherShopPage(k, c.title, otherNames, word) ? OTHER_SHOP : k;
  };

  const rows: Row[] = MODELS.map((m) => {
    const resp = (r?: Results) => r?.responses.find((x) => x.model_id === m.id);
    const nowResp = resp(results[0]);
    const prevResp = resp(results[1]);
    const rankIn = (x?: { entities: { id: string; rank?: number }[] }) => x?.entities.find((e) => e.id === entity.id)?.rank;
    const nowRank = rankIn(nowResp);
    const prevRank = rankIn(prevResp);

    // 링크: 받은 주 전부
    const ourLinks: Row["ourLinks"] = [];
    const groups = new Map<string, LinkGroup>();
    const distinctAll = new Set<string>();
    let total = 0;
    for (const r of results) {
      const x = resp(r);
      if (!x) continue;
      for (const c of uniqueCitations(x.citations)) {
        total++;
        distinctAll.add(c.url);
        const ours = isOurLink(c, names, website, mine);
        if (ours) ourLinks.push({ week: r.week_start, url: c.url, title: c.title ?? c.url });
        const k = kindOf(c, ours);
        const g = groups.get(k.kind) ?? { ...k, type: c.type, count: 0, distinct: 0, domains: [], examples: [] };
        g.count++;
        if (!g.domains.includes(c.domain)) g.domains.push(c.domain);
        if (g.examples.length < 3 && c.title && !g.examples.some((e) => e.url === c.url)) g.examples.push({ title: c.title, url: c.url });
        groups.set(k.kind, g);
      }
    }
    for (const g of groups.values()) {
      const urls = new Set<string>();
      for (const r of results) for (const c of resp(r)?.citations ?? []) {
        const k = kindOf(c, isOurLink(c, names, website, mine));
        if (k.kind === g.kind) urls.add(c.url);
      }
      g.distinct = urls.size;
    }
    const linkWeeks = new Set(ourLinks.map((l) => l.week));
    for (const r of input.older ?? []) {
      if ((resp(r)?.citations ?? []).some((c) => isOurLink(c, names, website, mine))) linkWeeks.add(r.week_start);
    }

    const stamps: Stamp[] = weeks.map((w) => {
      const r = allResults.find((x) => x.week_start === w);
      if (r) {
        const x = resp(r);
        if (!x) return { week: w, state: "unmeasured" };
        const rk = rankIn(x);
        return rk ? { week: w, state: "named", rank: rk, link: linkWeeks.has(w) } : { week: w, state: "not", link: linkWeeks.has(w) };
      }
      const p = history?.points.find((x) => x.week_start === w && x.model_id === m.id && x.entity_id === entity.id);
      if (!p) return { week: w, state: "unmeasured" };
      return p.mentioned && p.rank != null
        ? { week: w, state: "named", rank: p.rank, link: linkWeeks.has(w) }
        : { week: w, state: "not", link: linkWeeks.has(w) };
    });
    const firstMeasured = stamps.find((s) => s.state !== "unmeasured")?.week;

    const prevOk = !!results[1] && results[1].week_start === addWeek(results[0].week_start, -7);
    let change: Row["change"] = "none";
    if (!prevOk) change = "unknown";
    else if (nowRank && !prevRank) change = "new";
    else if (!nowRank && prevRank) change = "lost";
    else if (nowRank && prevRank) change = nowRank < prevRank ? "up" : nowRank > prevRank ? "down" : "same";

    const cell = cells.find((c) => c.model_id === m.id);
    const instead = nowRank ? [] : (nowResp?.entities ?? [])
      .filter((e) => e.id !== entity.id && e.rank != null)
      .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
      .slice(0, 3)
      .map((e) => ({ name: e.name, rank: e.rank!, slug: e.slug ?? slugOf(results[0], e.id) }));

    return {
      modelId: m.id,
      label: m.label,
      namesShops: naming.has(m.id),
      firstWeek: firstMeasured,
      stamps,
      now: { named: !!nowRank, rank: nowRank },
      prev: { named: !!prevRank, rank: prevRank },
      change,
      four: cell ? { trials: cell.trials, mentions: cell.mentions, meanRank: cell.mean_rank } : null,
      links: { total, distinct: distinctAll.size, groups: [...groups.values()].sort((a, b) => b.count - a.count) },
      ourLinks,
      quote: nowRank ? quoteFor(nowResp?.response_text ?? null, names) : undefined,
      instead,
    };
  });

  const denominator = rows.filter((r) => r.namesShops).length || rows.length;
  const namedNow = rows.filter((r) => r.namesShops && r.now.named).length;
  const reg = overview?.regions.find((x) => x.region_slug === input.regionSlug && x.category_key === input.categoryKey);

  return {
    question: { slug: latest.question.slug, text: latest.question.text, id: latest.question.id },
    latestWeek: latest.week_start,
    measuredAt: latest.meta.measured_at,
    weeks,
    rows,
    denominator,
    namedNow,
    rank: reg ? { rank: reg.rank, score: reg.score, week: reg.week_start, questionId: reg.question_id } : undefined,
    fourWeekFrom: latest.cells_4w?.from_week,
    fourWeekTo: latest.cells_4w?.to_week,
    weeksFetched: results.length,
    stampWeeksFetched: allResults.length,
    hasHistory: !!history,
  };
}

/** 질문 하나의 이번 주 요약: 가게마다 이름을 댄 AI 수 (첫 화면 근거) */
/** 답 속 entities에는 slug가 없을 때가 있어, results.entities에서 찾는다 (GenRank.com 가게 페이지 주소용) */
export function slugOf(r: Results | undefined, id: string): string | undefined {
  return r?.entities?.find((e) => e.id === id)?.slug || undefined;
}

export function questionSpread(r: Results) {
  const byEntity = new Map<string, { id: string; slug?: string; name: string; models: { id: string; rank: number }[] }>();
  const perModel: Record<string, number> = {};
  const platforms = new Set<string>();
  for (const resp of r.responses.filter((x) => isPanel(x.model_id))) {
    const shopsHere = resp.entities.filter((e) => {
      if (isPlatformName(e.name)) { platforms.add(e.name); return false; }
      return true;
    });
    perModel[resp.model_id] = shopsHere.length;
    for (const e of shopsHere) {
      const x = byEntity.get(e.id) ?? { id: e.id, slug: e.slug ?? slugOf(r, e.id), name: e.name, models: [] };
      if (!x.models.some((m) => m.id === resp.model_id)) x.models.push({ id: resp.model_id, rank: e.rank ?? 0 });
      byEntity.set(e.id, x);
    }
  }
  const shops = [...byEntity.values()];
  const count = (n: number) => shops.filter((s) => s.models.length === n).length;
  const firstByModel = r.responses.filter((x) => isPanel(x.model_id))
    .map((resp) => ({ model: resp.model_id, shop: resp.entities.filter((e) => !isPlatformName(e.name)).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0] }))
    .filter((x) => x.shop);
  return {
    total: shops.length,
    one: count(1),
    two: count(2),
    threePlus: shops.filter((s) => s.models.length >= 3).length,
    perModel,
    shared: shops.filter((s) => s.models.length >= 2).sort((a, b) => b.models.length - a.models.length),
    firstByModel,
    shops,
    /** 가게가 아니라 뺀 서비스 이름 */
    platforms: [...platforms],
  };
}

export type SeenChange = { label: string; from: Stamp; to: Stamp; kind: "new" | "lost" | "up" | "down" | "same" | "none" | "unknown" };

/**
 * 지난번 본 주(seen)와 이번 주를 AI마다 비교한다. 서버에 아무것도 저장하지 않고
 * 화면 주소의 ?seen= 값만 쓴다. seen이 출석부 8주 밖이면 inWindow=false.
 */
export function sinceSeen(L: Ledger, seen: string): { seen: string; inWindow: boolean; rows: SeenChange[] } {
  const i = L.weeks.indexOf(seen);
  if (i < 0 || seen >= L.latestWeek) return { seen, inWindow: false, rows: [] };
  const rows = L.rows.filter((r) => r.namesShops).map((r): SeenChange => {
    const from = r.stamps[i];
    const to = r.stamps[r.stamps.length - 1];
    let kind: SeenChange["kind"];
    if (from.state === "unmeasured" || to.state === "unmeasured") kind = "unknown";
    else if (from.state === "named" && to.state === "named") kind = to.rank! < from.rank! ? "up" : to.rank! > from.rank! ? "down" : "same";
    else if (to.state === "named") kind = "new";
    else if (from.state === "named") kind = "lost";
    else kind = "none";
    return { label: r.label, from, to, kind };
  });
  return { seen, inWindow: true, rows };
}
