// API 응답을 모아 화면 하나에 필요한 것을 만든다. 질문 단위 응답은 모든 가게가 같이 쓴다.
import { api, GenRankError, type Category, type Entity, type Receipt, type Region, type Results } from "./genrank.js";
import { addDays } from "./html.js";
import { isPanel } from "./config.js";
import { buildLedger, questionSpread, type Ledger } from "./ledger.js";
import { lookupLicense, type LicenseLookup } from "./license.js";
import { normalize, variants } from "./names.js";

export type Ctx = {
  regions: Region[];
  categoryNames: Record<string, string>;
  receipts: Receipt[];
};

export async function loadCtx(): Promise<Ctx> {
  const [r, c] = await Promise.all([api.regions(), api.categories()]);
  const names: Record<string, string> = {};
  const walk = (xs: Category[]) => xs.forEach((x) => { names[x.key] = x.name_ko; if (x.children) walk(x.children); });
  walk(c.data.categories);
  return { regions: r.data.regions, categoryNames: names, receipts: [r.receipt, c.receipt] };
}

export function regionLabel(ctx: Ctx, region: Region): string {
  const parent = region.parent_id ? ctx.regions.find((x) => x.id === region.parent_id) : undefined;
  return parent ? `${parent.name_ko} ${region.name_ko}` : region.name_ko;
}

export function parseSlug(slug: string): { categoryKey: string; regionSlug: string } | undefined {
  const i = slug.lastIndexOf("--");
  if (i < 1) return undefined;
  return { categoryKey: slug.slice(0, i), regionSlug: slug.slice(i + 2) };
}

/** 지역과 업종이 GenRank에서 측정되는 짝인지 */
export function resolvePair(ctx: Ctx, regionSlug: string, categoryKey: string) {
  const region = ctx.regions.find((r) => r.slug === regionSlug);
  if (!region) return { error: "region" as const };
  const leaf = region.leaves.find((l) => l.key === categoryKey);
  const parent = region.parent_id ? ctx.regions.find((x) => x.id === region.parent_id) : undefined;
  if (!leaf) return { error: "pair" as const, region, parent };
  return { region, parent, leaf, slug: `${categoryKey}--${regionSlug}` };
}

export type WeeksData = { results: Results[]; receipts: Receipt[] };

/** 최근 주 + 지난 3주 결과. 지난 주는 바뀌지 않으니 오래 저장. 실패한 주는 빼고 계속. */
export async function loadWeeks(slug: string, regionId: string): Promise<WeeksData> {
  const latest = await api.results(slug, regionId);
  const w0 = latest.data.week_start;
  const prev = await Promise.allSettled([7, 14, 21].map((d) => api.results(slug, regionId, addDays(w0, -d))));
  const results = [latest.data];
  const receipts = [latest.receipt];
  for (const p of prev) if (p.status === "fulfilled" && p.value.data.week_start) {
    results.push(p.value.data);
    receipts.push(p.value.receipt);
  }
  return { results, receipts };
}

/** 이 질문에 4주 동안 나온 가게 이름 목록 (자동완성, 이름 맞추기) */
export function questionEntities(results: Results[]) {
  const map = new Map<string, { id: string; name: string; lastWeek: string; models: Set<string> }>();
  for (const r of results) {
    for (const e of r.entities ?? []) {
      if (!map.has(e.id)) map.set(e.id, { id: e.id, name: e.name, lastWeek: r.week_start, models: new Set() });
    }
    for (const resp of r.responses.filter((x) => isPanel(x.model_id))) for (const e of resp.entities) {
      const x = map.get(e.id) ?? { id: e.id, name: e.name, lastWeek: r.week_start, models: new Set<string>() };
      x.models.add(resp.model_id);
      map.set(e.id, x);
    }
  }
  return [...map.values()];
}

/** 입력한 이름과 맞는 GenRank 가게. 질문 안에서 먼저 찾고, 없으면 검색 API 한 번. */
export async function findShops(name: string, slug: string, regionId: string, categoryKey: string, results: Results[]) {
  const q = variants(name);
  const inQuestion = questionEntities(results).filter((e) => {
    const ev = variants(e.name);
    return ev.some((v) => q.some((x) => x.length >= 2 && (v.includes(x) || x.includes(v))));
  });
  if (inQuestion.length) return { matches: inQuestion.map((e) => ({ id: e.id, name: e.name })), searched: false };
  try {
    const s = await api.search(name, regionId);
    const ok = s.data.entities.filter((e) => !e.categories || e.categories.some((c) => c.key === categoryKey));
    return { matches: ok.map((e) => ({ id: e.id, name: e.name })), searched: true, receipt: s.receipt };
  } catch (e) {
    if (e instanceof GenRankError && e.status === 404) return { matches: [], searched: true };
    throw e;
  }
}

export type ShopPage = {
  mine: string[];
  ledger: Ledger;
  entity: Entity;
  regionName: string;
  categoryName: string;
  license: LicenseLookup;
  receipts: Receipt[];
  stale: boolean;
};

export async function loadShop(ctx: Ctx, slug: string, entityId: string, mine: string[] = []): Promise<ShopPage | { error: string }> {
  const p = parseSlug(slug);
  if (!p) return { error: "slug" };
  const pair = resolvePair(ctx, p.regionSlug, p.categoryKey);
  if (!("slug" in pair) || !pair.slug) return { error: "pair" };
  const { region, parent } = pair;
  const weeks = await loadWeeks(slug, region.id);
  const fromQuestion = questionEntities(weeks.results).find((e) => e.id === entityId);
  // 질문 답에 나온 가게면 기록과 개요를 같이, 아니면 개요로 가게가 있는지 먼저 본다 (없는 id로 호출을 낭비하지 않게)
  const ovFirst = fromQuestion ? undefined : await api.overview(entityId, region.id).then((x) => x, () => undefined);
  if (!fromQuestion && !ovFirst) return { error: "entity" };
  const [hist, ov] = await Promise.allSettled([
    api.history(slug, region.id, entityId, 8),
    ovFirst ? Promise.resolve(ovFirst) : api.overview(entityId, region.id),
  ]);
  const overview = ov.status === "fulfilled" ? ov.value.data : undefined;
  const entity: Entity = overview?.entity ?? { id: entityId, slug: entityId, name: fromQuestion!.name, aliases: [], website: null, region_id: region.id };
  const ledger = buildLedger({
    results: weeks.results,
    history: hist.status === "fulfilled" ? hist.value.data : undefined,
    overview,
    entity,
    regionSlug: region.slug,
    categoryKey: p.categoryKey,
    mine,
  });
  const license = await lookupLicense({ names: [entity.name, ...(entity.aliases ?? [])].slice(0, 3), categoryKey: p.categoryKey, region, parent })
    .catch(() => ({ state: "failed", reason: "공공데이터포털 응답을 받지 못했어요", receipt: [] }) as LicenseLookup);
  const receipts = [...weeks.receipts];
  if (hist.status === "fulfilled") receipts.push(hist.value.receipt);
  if (ov.status === "fulfilled") receipts.push(ov.value.receipt);
  return {
    mine, ledger, entity, license, receipts,
    regionName: regionLabel(ctx, region),
    categoryName: ctx.categoryNames[p.categoryKey] ?? p.categoryKey,
    stale: receipts.some((r) => r.stale),
  };
}

/** GenRank에 없는 가게: 이 질문에서 AI들이 링크를 단 곳을 모아 체크리스트로 */
export async function loadZero(ctx: Ctx, slug: string, name: string) {
  const p = parseSlug(slug)!;
  const pair = resolvePair(ctx, p.regionSlug, p.categoryKey);
  if (!("slug" in pair) || !pair.slug) return { error: "pair" as const };
  const { region, parent } = pair;
  const weeks = await loadWeeks(slug, region.id);
  const gate = await api.categoryQuestions(p.categoryKey, region.id).then((x) => ({ q: x.data.questions.find((q) => q.slug === slug), receipt: x.receipt })).catch(() => undefined);
  const license = await lookupLicense({ names: [name], categoryKey: p.categoryKey, region, parent })
    .catch(() => ({ state: "failed", reason: "공공데이터포털 응답을 받지 못했어요", receipt: [] }) as LicenseLookup);
  const spread = questionSpread(weeks.results[0]);
  return {
    weeks, gate, license, spread, region, name,
    regionName: regionLabel(ctx, region),
    categoryName: ctx.categoryNames[p.categoryKey] ?? p.categoryKey,
    entitiesSeen: questionEntities(weeks.results).length,
  };
}

export { normalize };
