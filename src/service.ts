// API 응답을 모아 화면 하나에 필요한 것을 만든다. 질문 단위 응답은 모든 가게가 같이 쓴다.
import { api, GenRankError, type Category, type Entity, type Receipt, type Region, type Results } from "./genrank.js";
import { addDays } from "./html.js";
import { isPanel } from "./config.js";
import { buildLedger, questionSpread, type Ledger } from "./ledger.js";
import { inRegion, lookupLicense, type LicenseLookup, type LicenseRecord } from "./license.js";
import { beforeAt, ensureRoad, ensureSeats, getRoad, getSeat, isRoad, namedWeeks, roadKey, type Seat, type SeatWeek } from "./seat.js";
import { isPlatformName, normalize, variants } from "./names.js";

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

export type WeeksData = { results: Results[]; older: Results[]; receipts: Receipt[] };

/** 최근 주 + 지난 3주 결과. 지난 주는 바뀌지 않으니 오래 저장. 실패한 주는 빼고 계속. */
export async function loadWeeks(slug: string, regionId: string): Promise<WeeksData> {
  const latest = await api.results(slug, regionId);
  const w0 = latest.data.week_start;
  // 지난 주 결과는 바뀌지 않아서 30일 캐시. 5~8주 전은 도장 8칸에만 쓴다.
  const prev = await Promise.allSettled([7, 14, 21, 28, 35, 42, 49].map((d) => api.results(slug, regionId, addDays(w0, -d))));
  const results = [latest.data];
  const older: Results[] = [];
  const receipts = [latest.receipt];
  prev.forEach((p, i) => {
    if (p.status !== "fulfilled" || !p.value.data.week_start) return;
    (i < 3 ? results : older).push(p.value.data);
    receipts.push(p.value.receipt);
  });
  return { results, older, receipts };
}

/** 이 질문에 4주 동안 나온 가게 이름 목록 (자동완성, 이름 맞추기) */
/**
 * 이 질문 답에 이름이 나온 가게: 지금 측정하는 AI 6개의 답만 세고, '네이버 예약' 같은 서비스 이름은 뺀다.
 * 고르기 화면, 0번 화면, 자동완성이 모두 이 수를 쓴다(화면끼리 숫자가 어긋나지 않게).
 */
export function questionEntities(results: Results[]) {
  const map = new Map<string, { id: string; name: string; lastWeek: string; models: Set<string> }>();
  for (const r of results) {
    for (const resp of r.responses.filter((x) => isPanel(x.model_id))) for (const e of resp.entities) {
      if (isPlatformName(e.name)) continue;
      const x = map.get(e.id) ?? { id: e.id, name: e.name, lastWeek: r.week_start, models: new Set<string>() };
      x.models.add(resp.model_id);
      map.set(e.id, x);
    }
  }
  return [...map.values()];
}

export type ShopMatch = { id: string; name: string; exact: boolean };

/** 입력한 이름과 이름이 똑같은가 (띄어쓰기, 지역 낱말, 괄호 별칭 차이는 같게 본다) */
export function sameName(input: string, shopName: string): boolean {
  const q = variants(input);
  return variants(shopName).some((v) => q.includes(v));
}

/** 이 지역과 그 아래 지역 id */
export function regionIdsUnder(ctx: Ctx | undefined, regionId: string): Set<string> {
  const ids = new Set([regionId]);
  if (!ctx) return ids;
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of ctx.regions) if (r.parent_id && ids.has(r.parent_id) && !ids.has(r.id)) { ids.add(r.id); grew = true; }
  }
  return ids;
}

/** 입력한 이름과 맞는 GenRank 가게. 질문 안에서 먼저 찾고, 없으면 검색 API 한 번(이 지역 가게만). */
export async function findShops(name: string, slug: string, regionId: string, categoryKey: string, results: Results[], ctx?: Ctx): Promise<{ matches: ShopMatch[]; searched: boolean; receipt?: Receipt }> {
  const q = variants(name);
  const inQuestion = questionEntities(results).filter((e) => {
    const ev = variants(e.name);
    return ev.some((v) => q.some((x) => x.length >= 2 && (v.includes(x) || x.includes(v))));
  });
  const withExact = (xs: { id: string; name: string }[]) => xs.map((e) => ({ id: e.id, name: e.name, exact: sameName(name, e.name) }))
    .sort((a, b) => Number(b.exact) - Number(a.exact));
  if (inQuestion.length) return { matches: withExact(inQuestion), searched: false };
  try {
    const s = await api.search(name, regionId);
    const inside = regionIdsUnder(ctx, regionId);
    const ok = s.data.entities
      .filter((e) => !e.categories || e.categories.some((c) => c.key === categoryKey))
      .filter((e) => !ctx || (e.region_id != null && inside.has(e.region_id)));
    return { matches: withExact(ok), searched: true, receipt: s.receipt };
  } catch (e) {
    if (e instanceof GenRankError && e.status === 404) return { matches: [], searched: true };
    throw e;
  }
}

export type SeatInfo = { seat?: Seat; me?: LicenseRecord; before: { r: LicenseRecord; weeks: SeatWeek[] }[]; myWeeks: SeatWeek[] };

/** 이 가게 인허가 주소의 옛 가게와, 그 이름들을 AI가 주마다 불렀는지 (주소 검색이 아직이면 뒤에서 시작) */
export async function seatFor(categoryKey: string, me: LicenseRecord | undefined, myName: string, weeks: Results[]): Promise<SeatInfo> {
  if (!me || !isRoad(me.roadAddress)) return { before: [], myWeeks: [] };
  const seat = await getSeat(categoryKey, me.roadAddress).catch(() => undefined);
  if (!seat?.complete) ensureSeats(categoryKey, [me.roadAddress], 1);
  const before = seat ? beforeAt(me, seat).slice(0, 3).map((r) => ({ r, weeks: namedWeeks(r.name, weeks) })) : [];
  return { seat, me, before, myWeeks: namedWeeks(myName, weeks) };
}

/** 주소로 찾기: 같은 건물 번호의 인허가 기록을 주소마다 묶고, 이름마다 AI가 주마다 불렀는지 */
export type PlaceGroup = { key: string; closed: { r: LicenseRecord; weeks: SeatWeek[] }[]; open: { r: LicenseRecord; weeks: SeatWeek[] }[] };
export type PlaceData = { road: string; seat?: Seat; groups: PlaceGroup[]; outside: number; weeks: number; latestWeek: string; question?: string };

const ymdN = (s: string) => Number((s ?? "").replace(/\D/g, "").slice(0, 8)) || 0;

/** 찾아 둔 기록을 이 지역 것만 주소(길·번호까지)로 묶는다. 문 닫은 곳은 최근에 닫은 곳부터, 영업 중은 최근 허가부터 */
export function placeGroups(seat: Seat, region: Region, parent: Region | undefined, results: Results[]): { groups: PlaceGroup[]; outside: number } {
  const inside = seat.records.filter((r) => inRegion(r.roadAddress, region, parent));
  const by = new Map<string, LicenseRecord[]>();
  for (const r of inside) by.set(roadKey(r.roadAddress), [...(by.get(roadKey(r.roadAddress)) ?? []), r]);
  const groups = [...by.entries()].map(([key, rs]) => ({
    key,
    closed: rs.filter((r) => !r.open && r.closedOn).sort((a, b) => ymdN(b.closedOn) - ymdN(a.closedOn)).slice(0, 4).map((r) => ({ r, weeks: namedWeeks(r.name, results) })),
    open: rs.filter((r) => r.open).sort((a, b) => ymdN(b.licensedOn) - ymdN(a.licensedOn)).slice(0, 3).map((r) => ({ r, weeks: namedWeeks(r.name, results) })),
  })).sort((a, b) => b.closed.length + b.open.length - (a.closed.length + a.open.length));
  const keys = new Set(inside.map((r) => r.roadAddress));
  return { groups: groups.slice(0, 3), outside: seat.records.filter((r) => !keys.has(r.roadAddress)).length };
}

export async function loadPlace(slug: string, region: Region, parent: Region | undefined, categoryKey: string, road: string): Promise<PlaceData> {
  const [weeks, seat] = await Promise.all([loadWeeks(slug, region.id), getRoad(categoryKey, road).catch(() => undefined)]);
  const all = [...weeks.results, ...weeks.older];
  // 한도가 풀릴 때까지는 다시 찾지 않는다
  if (!seat?.complete && !(seat?.limitedUntil && seat.limitedUntil > Date.now())) ensureRoad(categoryKey, road);
  const { groups, outside } = seat ? placeGroups(seat, region, parent, all) : { groups: [], outside: 0 };
  return { road, seat, groups, outside, weeks: all.length, latestWeek: weeks.results[0].week_start, question: weeks.results[0].question?.text };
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
  seat?: SeatInfo;
};

export async function loadShop(ctx: Ctx, slug: string, entityId: string, mine: string[] = [], opts: { license?: boolean } = {}): Promise<ShopPage | { error: string }> {
  const p = parseSlug(slug);
  if (!p) return { error: "slug" };
  const pair = resolvePair(ctx, p.regionSlug, p.categoryKey);
  if (!("slug" in pair) || !pair.slug) return { error: "pair" };
  const { region, parent } = pair;
  const weeks = await loadWeeks(slug, region.id);
  const fromQuestion = questionEntities(weeks.results).find((e) => e.id === entityId);
  // 질문 답에 없는 id는 개요 한 번으로 가게가 있는지 먼저 본다 (없는 id로 호출을 낭비하지 않게)
  const ov = await api.overview(entityId, region.id).then((x) => x, () => undefined);
  if (!fromQuestion && !ov) return { error: "entity" };
  // 도장 8칸은 8주 결과로 채운다. 결과를 못 받은 주가 있을 때만 history 한 번으로 그 주를 메운다.
  const missing = weeks.results.length + weeks.older.length < 8;
  const hist = missing ? await api.history(slug, region.id, entityId, 8).then((x) => x, () => undefined) : undefined;
  const overview = ov?.data;
  const entity: Entity = overview?.entity ?? { id: entityId, slug: entityId, name: fromQuestion!.name, aliases: [], website: null, region_id: region.id };
  const ledger = buildLedger({
    results: weeks.results,
    older: weeks.older,
    history: hist?.data,
    overview,
    entity,
    regionSlug: region.slug,
    categoryKey: p.categoryKey,
    mine,
  });
  // 링크 미리보기 그림처럼 인허가가 필요 없는 곳은 느린 공공데이터포털을 부르지 않는다
  const license = opts.license === false
    ? ({ state: "skipped", reason: "인허가 확인 안 함" } as LicenseLookup)
    : await lookupLicense({ names: [entity.name, ...(entity.aliases ?? [])].slice(0, 3), categoryKey: p.categoryKey, region, parent, entityId })
      .catch(() => ({ state: "failed", reason: "공공데이터포털 응답을 받지 못했어요", receipt: [] }) as LicenseLookup);
  const seat = license.state === "ok" && license.best
    ? await seatFor(p.categoryKey, license.best, entity.name, [...weeks.results, ...weeks.older]).catch(() => undefined) : undefined;
  const receipts = [...weeks.receipts];
  if (ov) receipts.push(ov.receipt);
  if (hist) receipts.push(hist.receipt);
  return {
    mine, ledger, entity, license, receipts, seat,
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
  const license = await lookupLicense({ names: [name], categoryKey: p.categoryKey, region, parent })
    .catch(() => ({ state: "failed", reason: "공공데이터포털 응답을 받지 못했어요", receipt: [] }) as LicenseLookup);
  const spread = questionSpread(weeks.results[0]);
  const seat = await seatFor(p.categoryKey, license.state === "ok" ? license.best : undefined, name, [...weeks.results, ...weeks.older]).catch(() => undefined);
  return {
    weeks, license, spread, region, name, seat,
    regionName: regionLabel(ctx, region),
    categoryName: ctx.categoryNames[p.categoryKey] ?? p.categoryKey,
    entitiesSeen: questionEntities(weeks.results).length,
  };
}

export { normalize };
