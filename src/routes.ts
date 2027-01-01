// 요청 → 응답. Vercel 함수와 로컬 개발 서버가 같은 함수를 쓴다.
import { QUESTION_PATH, questionCalendar, shopCalendar, SHOP_PATH } from "./calendar.js";
import { DEMOS, GHOST_SETS, SITE, licenseServicesFor } from "./config.js";
import { ensureFactCheck, getFactCheck, needsRun, refreshFactCheck } from "./factcheck.js";
import { api, GenRankError } from "./genrank.js";
import { addDays, esc, md } from "./html.js";
import { isGenericName } from "./names.js";
import { findShops, loadCtx, loadPlace, loadShop, loadWeeks, loadZero, parseSlug, questionEntities, resolvePair, regionLabel } from "./service.js";
import { placePage } from "./views/place.js";
import { homePage, worst, type FactCard, type SeatHeadline } from "./views/home.js";
import { ghostOf, type Ghost } from "./ghost.js";
import type { FactCheck } from "./factcheck.js";
import type { LicenseRecord } from "./license.js";
import { pickPage, statePage, zeroPage } from "./views/misc.js";
import { shopPage } from "./views/shop.js";
import { factPage } from "./views/facts.js";
import { ghostItems, ghostsPage, ghostTotals, type GhostRegion } from "./views/ghosts.js";
import { ensureSeats, getSeat, isRoad, lookupSeat, namedWeeks, nowAt, probeSeat, roadOf, type Seat, type SeatWeek } from "./seat.js";
import { parseReported, reportStatus } from "./reported.js";
import { factOg, ghostsOg, homeOg, png, shopOg, type ShopOg } from "./og.js";
import type { Ledger } from "./ledger.js";

/** 다음 일요일 06:00 KST까지 CDN에 둔다. 그 시각이 지났는데 새 주가 없으면 1시간마다 다시 본다. */
export function cacheHeader(latestWeek?: string | null, now = Date.now()): string {
  if (!latestWeek) return "public, s-maxage=600, stale-while-revalidate=3600";
  const until = Date.parse(addDays(latestWeek, 7) + "T06:00:00+09:00");
  const sec = Math.floor((until - now) / 1000);
  const maxAge = sec > 3600 ? sec : 3600;
  return `public, max-age=300, s-maxage=${maxAge}, stale-while-revalidate=86400, stale-if-error=604800`;
}

/** ?site= 로 받은 내 글·홈페이지 주소: http(s)만, 200자, 3개까지. 저장하지 않는다. */
export function parseSites(u: URL): string[] {
  const out: string[] = [];
  for (const raw of u.searchParams.getAll("site").flatMap((x) => x.split(/[\s,]+/))) {
    if (!raw || raw.length > 200) continue;
    try {
      const x = new URL(raw);
      if ((x.protocol === "https:" || x.protocol === "http:") && !out.includes(x.toString())) out.push(x.toString());
    } catch { /* 주소 아님 */ }
  }
  return out.slice(0, 3);
}

/** ?seen=YYYY-MM-DD: 지난번 이 화면을 본 측정 주. 날짜 모양만 받고 나머지는 화면이 판단한다. */
export function parseSeen(u: URL): string | undefined {
  const v = u.searchParams.get("seen") ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z")) ? v : undefined;
}

/** /cal.ics?path=/s/<질문>/<가게> 또는 /q/<질문>&name=…: 일요일 아침마다 그 화면을 여는 반복 일정 */
export function calRoute(req: Request): Response {
  const u = new URL(req.url);
  const path = u.searchParams.get("path") ?? "";
  const name = u.searchParams.get("name") ?? "";
  const body = SHOP_PATH.test(path) ? shopCalendar(u.origin, path, name)
    : QUESTION_PATH.test(path) || GHOSTS_PATH.test(path) ? questionCalendar(u.origin, path, name) : "";
  if (!body) return new Response("bad path", { status: 400, headers: { "cache-control": "no-store" } });
  return new Response(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="ai-chulseokbu.ics"`,
      "cache-control": "public, max-age=3600, s-maxage=86400",
    },
  });
}

function html(body: string, status = 200, cache = "no-store"): Response {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": cache } });
}

const hits = new Map<string, number[]>();
/** IP당 분당 횟수 제한. GenRank 한도를 한 사람이 다 쓰지 않게. 찾기와 가게 화면은 따로 센다. */
export function rateLimited(req: Request, limit = 20, bucket = "find"): boolean {
  const ip = bucket + ":" + (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const now = Date.now();
  const xs = (hits.get(ip) ?? []).filter((t) => now - t < 60000);
  xs.push(now);
  hits.set(ip, xs);
  return xs.length > limit;
}

const demoLinks = () => DEMOS.map((d) => ({ href: `/s/${d.category}--${d.region}/${d.entity}`, label: `${d.note}, ${d.name}` }));

function failPage(e: unknown): Response {
  if (e instanceof GenRankError) {
    if (e.status === 429 && e.code === "DAILY_QUOTA") {
      // 화면은 정상 응답으로 보낸다: 저장해 둔 예시 화면으로 이어지게
      return html(statePage("오늘 조회 한도를 다 썼어요", "AI 출석부는 GenRank.com API를 하루에 정해진 횟수만큼 불러요. 한국 시간 밤 12시에 다시 열려요. 그동안 아래 예시 가게와 이미 열어 본 가게는 저장해 둔 화면으로 볼 수 있어요.", { links: demoLinks() }), 200);
    }
    if (e.status === 429) return html(statePage("잠시 뒤에 다시 열어 주세요", "1분 동안 조회가 몰렸어요. 1분쯤 뒤에 다시 열어 주세요."), 503);
    if (e.status === 404) return html(statePage("찾는 질문이나 가게가 없어요", "주소가 바뀌었거나 GenRank에서 빠진 항목이에요."), 404);
    return html(statePage("GenRank에 연결하지 못했어요", "잠시 뒤 다시 열어 주세요. 다른 화면은 저장해 둔 사본으로 보일 수 있어요."), 503);
  }
  console.error(e instanceof Error ? e.message : "unknown error");
  return html(statePage("화면을 만들다 멈췄어요", "잠시 뒤 다시 열어 주세요."), 500);
}

/** 폐업 기록만 있는 가게마다 GenRank history(최근 8주)로 폐업 뒤에도 AI가 부른 주를 센다 (가게마다 한 번, 30분 저장) */
export async function ghostsFor(fc: Pick<FactCheck, "rows">, slug: string, regionId: string): Promise<Map<string, Ghost>> {
  const rows = fc.rows.filter((r) => r.status === "closed" && r.record?.closedOn).slice(0, 6);
  const out = new Map<string, Ghost>();
  await Promise.all(rows.map(async (r) => {
    const h = await api.history(slug, regionId, r.id, 8).then((x) => x.data).catch(() => undefined);
    const g = h ? ghostOf(h, r.id, r.record!.closedOn) : undefined;
    if (g) out.set(r.id, g);
  }));
  return out;
}

/** 아직 주소 검색이 안 끝난 폐업 줄이 있나 */
export const seatsPending = (m?: Map<string, RowSeat>) => !!m && [...m.values()].some((x) => !x.seat?.complete);

export type RowSeat = { seat?: Seat; now: LicenseRecord[]; nowWeeks?: SeatWeek[] };

/** 폐업 기록만 있는 줄마다 같은 주소에 지금 영업 중인 가게. 주소 기록이 없으면 뒤에서 찾기 시작 (요청 하나에 budget.n곳까지) */
export async function seatsFor(fc: Pick<FactCheck, "rows">, categoryKey: string, slug: string, regionId: string, budget: { n: number }): Promise<Map<string, RowSeat>> {
  const rows = fc.rows.filter((r) => r.status === "closed" && r.record?.address && isRoad(r.record.address));
  const out = new Map<string, RowSeat>();
  const missing: string[] = [];
  await Promise.all(rows.map(async (r) => {
    const seat = await getSeat(categoryKey, r.record!.address).catch(() => undefined);
    if (!seat?.complete) missing.push(r.record!.address);
    out.set(r.id, { seat, now: seat ? nowAt({ name: r.record!.name, address: r.record!.address, closedOn: r.record!.closedOn }, seat) : [] });
  }));
  if (missing.length && budget.n > 0) {
    const take = missing.slice(0, budget.n);
    budget.n -= take.length;
    ensureSeats(categoryKey, take, take.length);
  }
  // 지금 가게 이름을 AI가 최근 8주 답에서 불렀는지
  if ([...out.values()].some((x) => x.now.length)) {
    const w = await loadWeeks(slug, regionId).catch(() => undefined);
    if (w) {
      const all = [...w.results, ...w.older];
      for (const x of out.values()) if (x.now.length) x.nowWeeks = namedWeeks(x.now[0].name, all);
    }
  }
  return out;
}

/** 첫 화면 맨 앞 카드: 12개 지역 카페 모아 보기(저장해 둔 값만 읽음)에서 가장 눈에 띄는 같은 자리 */
async function seatHeadline(): Promise<SeatHeadline | undefined> {
  const regions = await ghostRegions("places-cafes", false);
  const t = ghostTotals(regions);
  const b = t.seatBest;
  if (!b?.item.g || t.done < t.regions) return undefined;
  const nw = b.item.region.seats?.get(b.item.r.id)?.nowWeeks;
  return {
    week: t.week, checked: t.checked, closed: t.closed, taken: t.seatTaken, href: "/ghosts/places-cafes",
    gq: b.item.region.latest?.question.slug, cat: "카페",
    rep: { slug: b.item.region.slug, id: b.item.r.id, place: b.item.region.place },
    gent: b.item.region.latest?.entities?.find((e) => e.id === b.item.r.id)?.slug ?? b.item.region.latest?.responses.flatMap((x) => x.entities).find((e) => e.id === b.item.r.id)?.slug,
    name: b.item.r.name, place: b.item.region.place.replace(/(광역시|특별자치도|특별자치시|특별시)$/, ""), closedOn: b.item.r.record?.closedOn,
    days: b.item.g.days, named: b.item.g.named, measured: b.item.g.measured,
    now: b.now.name, nowOn: b.now.licensedOn, nowNamed: nw?.filter((w) => w.named).length, nowMeasured: nw?.length,
  };
}

const within = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);

export async function homeRoute(req: Request): Promise<Response> {
  try {
    const u = new URL(req.url);
    const ctx = await loadCtx();
    const headP = within(seatHeadline().catch(() => undefined), 4000);
    // 예시 질문 셋의 이번 주 답과 사실 확인 (모두 저장해 둔 값이라 보통 GenRank 호출 0번)
    const demos = await Promise.all(DEMOS.map(async (d) => {
      const region = ctx.regions.find((r) => r.slug === d.region);
      const slug = `${d.category}--${d.region}`;
      const latest = region ? await api.results(slug, region.id).then((x) => x.data).catch(() => undefined) : undefined;
      const fc = latest ? await getFactCheck(slug, latest.week_start).catch(() => undefined) : undefined;
      if (latest && region) {
        const pair = resolvePair(ctx, d.region, d.category);
        if ("slug" in pair && pair.slug) ensureFactCheck(latest, slug, d.category, pair.region, pair.parent, fc);
      }
      // 카드에 예로 드는 폐업 가게가 폐업 기록 뒤에도 AI 답에 나온 주
      const w = fc ? worst(fc) : undefined;
      const g = w && region && w.status === "closed" ? (await ghostsFor({ ...fc!, rows: [w] }, slug, region.id)).get(w.id) : undefined;
      // 그 폐업 가게 자리에 지금 있는 가게 (같은 자리)
      const seats = w && region && w.status === "closed" ? await seatsFor({ rows: [w] }, d.category, slug, region.id, { n: 1 }).catch(() => undefined) : undefined;
      return { d, slug, latest, fc, ghost: g && w ? { id: w.id, g } : undefined, seat: w ? seats?.get(w.id) : undefined, place: region ? placeOf(ctx, region) : d.region };
    }));
    const demo = demos[0].latest;
    const cards: FactCard[] = demos.filter((x) => x.latest).map((x) => {
      // 가게 id → GenRank.com 가게 슬러그 (첫 화면 목록의 가게 이름을 원래 페이지로)
      const ents: Record<string, string> = {};
      for (const e of x.latest!.entities ?? []) if (e.slug) ents[e.id] = e.slug;
      for (const resp of x.latest!.responses) for (const e of resp.entities) if (e.slug && !ents[e.id]) ents[e.id] = e.slug;
      return {
        slug: x.slug, place: x.place, week: x.latest!.week_start, fc: x.fc, ghost: x.ghost, seat: x.seat, gq: x.latest!.question.slug, ents,
        label: `${x.place} ${ctx.categoryNames[x.d.category] ?? x.d.category}`,
      };
    });
    const pre = { region: u.searchParams.get("region") ?? "", category: u.searchParams.get("category") ?? "" };
    const head = await headP;
    const done = !!head && demos.every((x) => x.fc && x.fc.totals.unknown === 0 && !(x.seat && !x.seat.seat?.complete));
    return html(homePage(ctx, demo, pre, cards, head), 200, done ? cacheHeader(demo?.week_start) : "public, max-age=60, s-maxage=300");
  } catch (e) {
    return failPage(e);
  }
}

export async function findRoute(req: Request): Promise<Response> {
  const u = new URL(req.url);
  const regionSlug = u.searchParams.get("region") ?? "";
  const categoryKey = u.searchParams.get("category") ?? "";
  const name = (u.searchParams.get("name") ?? "").trim().slice(0, 40);
  if (name.length < 2) return html(statePage("가게 이름을 두 글자 이상 적어 주세요", "예) 완플란트, 르에보, 윈드스톤"), 400);
  if (isGenericName(name)) return html(statePage("가게 이름을 적어 주세요", `“${esc(name)}”처럼 업종 이름만으로는 가게를 고를 수 없어요. 간판에 적힌 가게 이름을 넣어 주세요. 예) 완플란트, 르에보, 윈드스톤`), 400);
  if (rateLimited(req)) return html(statePage("너무 빨리 찾고 있어요", "1분 뒤에 다시 찾아 주세요."), 429);
  try {
    const ctx = await loadCtx();
    const pair = resolvePair(ctx, regionSlug, categoryKey);
    if (pair.error === "region") return html(statePage("이 지역은 아직 측정하지 않아요", "GenRank 지역 지수에 있는 지역만 볼 수 있어요."), 404);
    if (!("slug" in pair) || !pair.slug) {
      const r = pair.region!;
      const links = r.leaves.filter((l) => l.published).slice(0, 12)
        .map((l) => ({ href: `/find?region=${r.slug}&category=${l.key}&name=${encodeURIComponent(name)}`, label: `${regionLabel(ctx, r)} ${ctx.categoryNames[l.key] ?? l.key}` }));
      return html(statePage(`${regionLabel(ctx, r)}에는 이 업종 질문이 없어요`, "GenRank가 이 지역에서 묻는 업종 중에 골라 주세요.", { links }), 404);
    }
    const weeks = await loadWeeks(pair.slug, pair.region.id);
    const siteQs = parseSites(u).map((x) => "site=" + encodeURIComponent(x)).join("&");
    // '내 가게가 없어요'를 누르면 비슷한 이름은 건너뛰고 0번 가게 화면으로
    const skip = u.searchParams.get("none") === "1";
    const found = skip ? { matches: [] } : await findShops(name, pair.slug, pair.region.id, categoryKey, weeks.results, ctx);
    const exact = found.matches.filter((m) => m.exact);
    // 이름이 똑같은 가게가 딱 하나이거나, 맞는 가게가 하나뿐이면 바로 넘긴다. 여럿이 비슷하면 고르게 한다
    const go = found.matches.length === 1 ? found.matches[0] : exact.length === 1 && found.matches.length <= 3 ? exact[0] : undefined;
    if (go) {
      return Response.redirect(new URL(`/s/${pair.slug}/${go.id}${siteQs ? "?" + siteQs : ""}`, u).toString(), 302);
    }
    if (found.matches.length) {
      const noneHref = `/find?region=${encodeURIComponent(regionSlug)}&category=${encodeURIComponent(categoryKey)}&name=${encodeURIComponent(name)}&none=1${siteQs ? "&" + siteQs : ""}`;
      return html(pickPage(name, pair.slug, found.matches, weeks.results[0].week_start, siteQs, noneHref));
    }
    const z = await loadZero(ctx, pair.slug, name);
    if ("error" in z) return failPage(new Error("zero"));
    return html(zeroPage(z, pair.slug), 200, "private, no-store");
  } catch (e) {
    return failPage(e);
  }
}

/** 주소로 찾기: 도로명 주소 → 그 건물 번호의 옛 가게·지금 가게를 AI가 주마다 불렀는지. 주소 찾기가 끝날 때까지 20초마다 다시 연다 */
export async function placeRoute(req: Request): Promise<Response> {
  const u = new URL(req.url);
  const regionSlug = u.searchParams.get("region") ?? "";
  const categoryKey = u.searchParams.get("category") ?? "";
  const input = (u.searchParams.get("addr") ?? "").trim().slice(0, 80);
  const road = roadOf(input);
  if (!road) return html(statePage("도로명 주소를 적어 주세요", "길 이름과 건물 번호가 있어야 찾을 수 있어요. 예) 대종로 480, 대흥로121번길 5. 지번 주소(○○동 123-4)로는 못 찾아요."), 400);
  if (rateLimited(req, 12, "place")) return html(statePage("너무 빨리 찾고 있어요", "1분 뒤에 다시 찾아 주세요."), 429);
  try {
    const ctx = await loadCtx();
    const pair = resolvePair(ctx, regionSlug, categoryKey);
    if (pair.error === "region") return html(statePage("이 지역은 아직 측정하지 않아요", "GenRank 지역 지수에 있는 지역만 볼 수 있어요."), 404);
    if (!("slug" in pair) || !pair.slug) {
      const r = pair.region!;
      const links = r.leaves.filter((l) => l.published).slice(0, 12)
        .map((l) => ({ href: `/place?region=${r.slug}&category=${l.key}&addr=${encodeURIComponent(input)}`, label: `${regionLabel(ctx, r)} ${ctx.categoryNames[l.key] ?? l.key}` }));
      return html(statePage(`${regionLabel(ctx, r)}에는 이 업종 질문이 없어요`, "GenRank가 이 지역에서 묻는 업종 중에 골라 주세요.", { links }), 404);
    }
    const d = await loadPlace(pair.slug, pair.region, pair.parent, categoryKey, road);
    return html(placePage({ ...d, slug: pair.slug, place: placeOf(ctx, pair.region), category: ctx.categoryNames[categoryKey] ?? categoryKey, region: regionSlug, categoryKey, input }), 200, "private, no-store");
  } catch (e) {
    return failPage(e);
  }
}

/** 첫 화면 '사실 확인': 지역·업종 → /q/<업종>--<지역>. 가게 이름 칸에서 Enter를 누르면 이름이 같이 와서 /find로 넘긴다 */
export async function checkRoute(req: Request): Promise<Response> {
  const u = new URL(req.url);
  if ((u.searchParams.get("name") ?? "").trim()) return Response.redirect(new URL(`/find${u.search}`, u).toString(), 302);
  if ((u.searchParams.get("addr") ?? "").trim()) return Response.redirect(new URL(`/place${u.search}`, u).toString(), 302);
  const region = u.searchParams.get("region") ?? "";
  const category = u.searchParams.get("category") ?? "";
  try {
    const ctx = await loadCtx();
    const pair = resolvePair(ctx, region, category);
    if (!("slug" in pair) || !pair.slug) return html(statePage("이 지역에는 이 업종 질문이 없어요", "GenRank가 이 지역에서 묻는 업종 중에 골라 주세요.", { links: demoLinks() }), 404);
    return Response.redirect(new URL(`/q/${pair.slug}`, u).toString(), 302);
  } catch (e) {
    return failPage(e);
  }
}

/** 화면에 쓰는 지역 이름 ("광주", "부산 부산진구") */
const placeOf = (ctx: Awaited<ReturnType<typeof loadCtx>>, region: Parameters<typeof regionLabel>[1]) => regionLabel(ctx, region);

/** AI 추천 사실 확인: 이번 주 이 질문에 AI들이 댄 가게를 인허가 자료와 맞춰 본 결과 */
export async function questionRoute(_req: Request, slug: string): Promise<Response> {
  const ps = parseSlug(slug);
  if (!ps) return html(statePage("주소가 맞지 않아요", "처음 화면에서 다시 찾아 주세요.", { links: demoLinks() }), 404);
  try {
    const ctx = await loadCtx();
    const pair = resolvePair(ctx, ps.regionSlug, ps.categoryKey);
    if (!("slug" in pair) || !pair.slug) return html(statePage("이 지역에는 이 업종 질문이 없어요", "GenRank 지역 지수에 있는 짝만 볼 수 있어요.", { links: demoLinks() }), 404);
    const category = ctx.categoryNames[ps.categoryKey] ?? ps.categoryKey;
    if (!licenseServicesFor(ps.categoryKey).length) {
      return html(statePage(`${category}은 맞춰 볼 인허가 자료가 없어요`, "지금은 병원·치과, 미용실, 카페·식당처럼 행정안전부 인허가 자료가 있는 업종만 확인해요.", { links: demoLinks() }), 404);
    }
    const latest = (await api.results(pair.slug, pair.region.id)).data;
    const fc = await getFactCheck(pair.slug, latest.week_start);
    ensureFactCheck(latest, pair.slug, ps.categoryKey, pair.region, pair.parent, fc);
    // 지난주 답 (지나간 주는 바뀌지 않아 30일 저장): 새로 나온 곳, 빠진 곳
    const prev = await api.results(pair.slug, pair.region.id, addDays(latest.week_start, -7)).then((x) => x.data).catch(() => undefined);
    const ghosts = fc ? await ghostsFor(fc, pair.slug, pair.region.id) : new Map<string, Ghost>();
    const seats = fc ? await seatsFor(fc, ps.categoryKey, pair.slug, pair.region.id, { n: 3 }) : undefined;
    const findHref = `/?region=${encodeURIComponent(ps.regionSlug)}&category=${encodeURIComponent(ps.categoryKey)}`;
    const done = fc && fc.totals.unknown === 0 && !seatsPending(seats);
    return html(factPage({ slug: pair.slug, place: placeOf(ctx, pair.region), category, latest, prev, fc, findHref, ghosts, seats }), 200,
      done ? cacheHeader(latest.week_start) : "public, max-age=30, s-maxage=60");
  } catch (e) {
    return failPage(e);
  }
}

const GHOSTS_PATH = /^\/ghosts\/[a-z0-9-]+$/;

/** 전국 모아 보기에 쓸 지역별 결과. kick이면 확인이 없는 지역을 한 번에 셋까지만 뒤에서 확인 시작 (공공데이터포털 한도). */
async function ghostRegions(categoryKey: string, kick: boolean): Promise<GhostRegion[]> {
  const set = GHOST_SETS[categoryKey];
  const ctx = await loadCtx();
  let kicked = 0;
  const seatBudget = { n: kick ? 4 : 0 };
  return Promise.all(set.regions.map(async (regionSlug) => {
    const pair = resolvePair(ctx, regionSlug, categoryKey);
    const slug = `${categoryKey}--${regionSlug}`;
    if (!("slug" in pair) || !pair.slug) return { slug, regionSlug, place: regionSlug, ghosts: new Map() };
    const latest = await api.results(pair.slug, pair.region.id).then((x) => x.data).catch(() => undefined);
    const fc = latest ? await getFactCheck(pair.slug, latest.week_start).catch(() => undefined) : undefined;
    if (kick && latest && needsRun(fc) && kicked < 4) { kicked++; ensureFactCheck(latest, pair.slug, categoryKey, pair.region, pair.parent, fc); }
    const ghosts = fc ? await ghostsFor(fc, pair.slug, pair.region.id) : new Map<string, Ghost>();
    const seats = fc ? await seatsFor(fc, categoryKey, pair.slug, pair.region.id, seatBudget) : undefined;
    return { slug, regionSlug, place: placeOf(ctx, pair.region), latest, fc, ghosts, seats };
  }));
}

/** 전국 모아 보기: 업종 하나를 여러 지역에서 */
export async function ghostsRoute(categoryKey: string): Promise<Response> {
  const set = GHOST_SETS[categoryKey];
  if (!set) return html(statePage("없는 화면이에요", "지금은 카페만 전국으로 모아 봐요.", { links: [{ href: "/ghosts/places-cafes", label: "AI가 아직 부르는 문 닫은 카페" }] }), 404);
  try {
    const regions = await ghostRegions(categoryKey, true);
    // 같은 자리 주소 검색이 남았으면 길게 저장하지 않는다 (다시 열면 채워진 화면)
    const done = regions.every((g) => g.fc && g.fc.totals.unknown === 0 && !seatsPending(g.seats));
    return html(ghostsPage({ categoryKey, label: set.label, regions }), 200, done ? cacheHeader(regions.find((g) => g.latest)?.latest?.week_start) : "public, max-age=30, s-maxage=60");
  } catch (e) {
    return failPage(e);
  }
}

export async function shopRoute(req: Request, slug: string, entityId: string): Promise<Response> {
  if (!parseSlug(slug) || !/^[0-9a-f-]{36}$/.test(entityId)) return html(statePage("주소가 맞지 않아요", "처음 화면에서 다시 찾아 주세요."), 404);
  try {
    const ctx = await loadCtx();
    const u = new URL(req.url);
    const mine = parseSites(u);
    const p = await loadShop(ctx, slug, entityId, mine);
    if ("error" in p) return html(statePage("이 가게 출석부를 찾지 못했어요", "이 질문 답에 나온 적 없는 가게예요. 처음 화면에서 이름으로 찾아 주세요."), 404);
    const seen = parseSeen(u);
    const facts = await getFactCheck(slug, p.ledger.latestWeek).catch(() => undefined);
    // 내 글 주소가 붙은 화면은 사람마다 달라서 CDN에 두지 않는다
    const seatWait = p.seat?.me && !p.seat.seat?.complete;
    return html(shopPage(p, seen, facts), 200, mine.length ? "private, no-store" : seatWait ? "public, max-age=30, s-maxage=60" : cacheHeader(p.ledger.latestWeek));
  } catch (e) {
    return failPage(e);
  }
}

/** 내가 지도에 알린 곳: 휴대폰이 기억한 (질문, 가게 id)마다 최신 측정 답에 그 가게가 아직 나오는지 */
export async function reportedRoute(req: Request): Promise<Response> {
  const keys = parseReported(new URL(req.url).searchParams.get("k"));
  if (!keys.length) return Response.json({ items: [] }, { status: 400, headers: { "cache-control": "no-store" } });
  try {
    const ctx = await loadCtx();
    const items = await Promise.all(keys.map(async (k) => {
      const ps = parseSlug(k.slug);
      const pair = ps && resolvePair(ctx, ps.regionSlug, ps.categoryKey);
      if (!pair || !("slug" in pair) || !pair.slug) return undefined;
      const latest = await api.results(pair.slug, pair.region.id).then((x) => x.data).catch(() => undefined);
      return latest ? reportStatus(k, latest) : undefined;
    }));
    const ok = items.filter((x) => x !== undefined);
    const week = ok.map((x) => x.week).sort().pop();
    return Response.json({ items: ok }, { headers: { "cache-control": week ? cacheHeader(week) : "no-store" } });
  } catch {
    return Response.json({ items: [] }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}

/** 자동완성: 이 질문 4주 답에 나온 가게 이름 (질문 하나에 한 번 받아 CDN에 둔다) */
export async function namesRoute(req: Request): Promise<Response> {
  const u = new URL(req.url);
  const region = u.searchParams.get("region") ?? "";
  const category = u.searchParams.get("category") ?? "";
  try {
    const ctx = await loadCtx();
    const pair = resolvePair(ctx, region, category);
    if (!("slug" in pair) || !pair.slug) return Response.json({ names: [] }, { status: 404 });
    const weeks = await loadWeeks(pair.slug, pair.region.id);
    const names = questionEntities(weeks.results).map((e) => ({ id: e.id, name: e.name, ais: e.models.size }));
    return Response.json({ slug: pair.slug, week: weeks.results[0].week_start, names },
      { headers: { "cache-control": cacheHeader(weeks.results[0].week_start) } });
  } catch {
    return Response.json({ names: [] }, { status: 503 });
  }
}

export async function healthRoute(req?: Request): Promise<Response> {
  // ?og=1: 미리보기 그림을 실제로 한 장 그려 본다 (글꼴 파일이 배포에 들어갔는지 확인용, GenRank 호출 없음)
  if (req && new URL(req.url).searchParams.get("og") === "1") {
    try {
      const r = png(homeOg({}), "no-store");
      const b = new Uint8Array(await r.arrayBuffer());
      return Response.json({ ok: true, og: { status: r.status, type: r.headers.get("content-type"), bytes: b.length } }, { headers: { "cache-control": "no-store" } });
    } catch (e) {
      return Response.json({ ok: false, og: { error: e instanceof Error ? e.message.slice(0, 200) : "error" } }, { status: 500, headers: { "cache-control": "no-store" } });
    }
  }
  // ?fc={업종--지역}: 이 질문 최신 주의 사실 확인이 공유 저장소에 있는지 (운영 확인용)
  const fcQ = req ? new URL(req.url).searchParams.get("fc") : null;
  if (fcQ && parseSlug(fcQ)) {
    const ps = parseSlug(fcQ)!;
    const ctx = await loadCtx();
    const pair = resolvePair(ctx, ps.regionSlug, ps.categoryKey);
    if (!("slug" in pair) || !pair.slug) return Response.json({ ok: false }, { status: 404 });
    const latest = (await api.results(pair.slug, pair.region.id)).data;
    const t0 = Date.now();
    const fc = await getFactCheck(pair.slug, latest.week_start);
    return Response.json({ ok: true, week: latest.week_start, ms: Date.now() - t0, fc: fc ? { totals: fc.totals, checkedAt: fc.checkedAt, rows: fc.rows.length, bytes: JSON.stringify(fc).length, limited: fc.limited } : null, needsRun: needsRun(fc) }, { headers: { "cache-control": "no-store" } });
  }
  const seatQ = req ? new URL(req.url).searchParams.get("seat") : null;
  if (seatQ) {
    // &run=1: 화면 뒤가 아니라 이 요청 안에서 주소를 찾아 보고 결과를 돌려준다 (저장까지 되는지 확인용)
    if (req && new URL(req.url).searchParams.get("run") === "1") {
      const t0 = Date.now();
      const seat = await lookupSeat("places-cafes", seatQ.slice(0, 120), { budgetMs: 200_000 }).catch((e) => ({ error: String(e).slice(0, 120) }));
      return Response.json({ ok: true, ms: Date.now() - t0, found: "records" in seat ? seat.records.map((r) => `${r.name}|${r.status}|${r.licensedOn}|${r.closedOn}|${r.roadAddress}`) : seat, complete: "complete" in seat ? seat.complete : undefined, after: await probeSeat("places-cafes", seatQ.slice(0, 120)) }, { headers: { "cache-control": "no-store" } });
    }
    return Response.json({ ok: true, seat: await probeSeat("places-cafes", seatQ.slice(0, 120)) }, { headers: { "cache-control": "no-store" } });
  }
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}

/**
 * 매주 일요일 측정이 끝난 뒤(Vercel Cron, 07시대 KST) 예시 가게 화면을 미리 받아 둔다.
 * 그 주 첫 방문자가 기다리지 않고, 한도가 막혀도 예시는 늘 열리게. CRON_SECRET이 맞을 때만 돈다.
 */
export async function warmRoute(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("unauthorized", { status: 401 });
  const ctx = await loadCtx();
  const done: string[] = [];
  for (const d of DEMOS) {
    const p = await loadShop(ctx, `${d.category}--${d.region}`, d.entity).catch(() => undefined);
    if (p && !("error" in p)) done.push(`${d.note} ${p.ledger.latestWeek}`);
  }
  // 예시 질문 셋의 사실 확인을 같이 돌린다 (공공데이터포털이 느려서 셋을 나란히, 4분 안에서 할 수 있는 만큼)
  const facts = await Promise.all(DEMOS.map(async (d) => {
    const pair = resolvePair(ctx, d.region, d.category);
    if (!("slug" in pair) || !pair.slug) return `${d.note} 없음`;
    const latest = (await api.results(pair.slug, pair.region.id)).data;
    const fc = await refreshFactCheck(latest, pair.slug, d.category, pair.region, pair.parent, { budgetMs: 230_000 }).catch(() => undefined)
      ?? await getFactCheck(pair.slug, latest.week_start);
    return fc ? `${d.note} ${fc.week} 확인 ${fc.rows.length - fc.totals.unknown}/${fc.rows.length}` : `${d.note} 확인 못 함`;
  }));
  return Response.json({ ok: done.length === DEMOS.length, warmed: done, facts }, { headers: { "cache-control": "no-store" } });
}

const ogStamps = (L: Ledger): ShopOg["stamps"] => L.rows.map((r) => ({
  modelId: r.modelId, state: !r.namesShops ? "off" : r.now.named ? "named" : "not", rank: r.now.rank,
}));

/** 링크 미리보기 그림: /og/home.png, /og/s/<질문>/<가게>.png, /og/q/<질문>.png, /og/ghosts/<업종>.png */
export async function ogRoute(path: string): Promise<Response> {
  const ctx = await loadCtx();
  const notFound = () => new Response("not found", { status: 404, headers: { "cache-control": "public, max-age=300" } });
  if (path === "/og/home.png") {
    const d = DEMOS[0];
    const p = await loadShop(ctx, `${d.category}--${d.region}`, d.entity, [], { license: false }).catch(() => undefined);
    const ok = p && !("error" in p) ? p : undefined;
    return png(homeOg({ week: ok ? md(ok.ledger.latestWeek) : undefined, stamps: ok ? ogStamps(ok.ledger) : undefined, name: ok?.entity.name }), cacheHeader(ok?.ledger.latestWeek));
  }
  const s = path.match(/^\/og\/s\/([^/]+)\/([0-9a-f-]{36})\.png$/);
  if (s) {
    const slug = decodeURIComponent(s[1]);
    if (!parseSlug(slug)) return notFound();
    const p = await loadShop(ctx, slug, s[2], [], { license: false });
    if ("error" in p) return notFound();
    const L = p.ledger;
    return png(shopOg({ name: p.entity.name, place: `${p.regionName} ${p.categoryName}`, week: md(L.latestWeek), named: L.namedNow, denominator: L.denominator, rank: L.rank?.rank, stamps: ogStamps(L) }), cacheHeader(L.latestWeek));
  }
  const q = path.match(/^\/og\/q\/([^/]+)\.png$/);
  if (q) {
    const ps = parseSlug(decodeURIComponent(q[1]));
    if (!ps) return notFound();
    const pair = resolvePair(ctx, ps.regionSlug, ps.categoryKey);
    if (!("slug" in pair) || !pair.slug) return notFound();
    const latest = (await api.results(pair.slug, pair.region.id)).data;
    const fc = await getFactCheck(pair.slug, latest.week_start);
    const place = placeOf(ctx, pair.region);
    const t = fc?.totals;
    const done = fc && t!.unknown === 0;
    return png(factOg({
      place, category: ctx.categoryNames[ps.categoryKey] ?? ps.categoryKey, week: md(latest.week_start),
      total: fc?.rows.length ?? 0, open: t?.open ?? 0, unknown: t?.unknown ?? 0,
      bad: t ? [{ label: "폐업 기록만", n: t.closed }, { label: `${place}에 없음`, n: t.elsewhere }, { label: "인허가 자료에 없음", n: t.none }] : [],
    }), done ? cacheHeader(latest.week_start) : "public, max-age=60, s-maxage=300");
  }
  const gh = path.match(/^\/og\/ghosts\/([a-z0-9-]+)\.png$/);
  if (gh && GHOST_SETS[gh[1]]) {
    const regions = await ghostRegions(gh[1], false);
    const t = ghostTotals(regions);
    const top = ghostItems(regions).filter((x) => x.g).slice(0, 3).map((x) => ({ name: x.r.name, place: x.region.place.replace(/^서울특별시 /, "서울 ").replace(/(광역시|특별자치도|특별자치시|특별시)$/, ""), days: x.g!.days, named: x.g!.named, measured: x.g!.measured }));
    const done = regions.every((g) => g.fc && g.fc.totals.unknown === 0);
    // 같은 자리: 옛 이름이 폐업 뒤 많이 불린 순서로, 지금 가게가 있는 곳 셋
    const seats = ghostItems(regions).flatMap((x) => {
      const st = x.region.seats?.get(x.r.id);
      return x.g && st?.now.length && st.nowWeeks ? [{ old: x.r.name, now: st.now[0].name, place: x.region.place, oldWeeks: x.g.named, nowWeeks: st.nowWeeks.filter((w) => w.named).length, measured: x.g.measured }] : [];
    });
    return png(ghostsOg({ label: GHOST_SETS[gh[1]].label, week: t.week ? md(t.week) : "", regions: t.regions, checked: t.checked, closed: t.closed, called: t.ghosts, top, taken: t.seatTaken, seats }),
      done ? cacheHeader(t.week) : "public, max-age=60, s-maxage=300");
  }
  return notFound();
}

/** 검색엔진용 주소 목록: 첫 화면, 사실 확인 화면(인허가 자료가 있는 지역·업종마다), 예시 가게 화면 */
export function sitemapXml(ctx: Awaited<ReturnType<typeof loadCtx>>, origin: string): string {
  const urls = ["/"];
  for (const r of ctx.regions) for (const l of r.leaves) {
    if (l.published && licenseServicesFor(l.key).length) urls.push(`/q/${l.key}--${r.slug}`);
  }
  for (const d of DEMOS) urls.push(`/s/${d.category}--${d.region}/${d.entity}`);
  for (const k of Object.keys(GHOST_SETS)) urls.push(`/ghosts/${k}`);
  const body = [...new Set(urls)].map((u) => `<url><loc>${esc(origin + u)}</loc><changefreq>weekly</changefreq></url>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>\n`;
}

/** 한 함수로 모든 경로를 나눈다 (vercel.json rewrites → /api/app) */
export async function route(req: Request): Promise<Response> {
  const u = new URL(req.url);
  const path = u.searchParams.get("__p") ?? u.pathname;
  if (path === "/" || path === "") return homeRoute(req);
  if (path === "/find") return findRoute(req);
  if (path === "/check") return checkRoute(req);
  if (path === "/place") return placeRoute(req);
  if (path === "/sitemap.xml") {
    try {
      return new Response(sitemapXml(await loadCtx(), SITE), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600, s-maxage=86400" } });
    } catch {
      return new Response("unavailable", { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  // 가게 화면과 자동완성도 GenRank 호출이 생길 수 있어서 같은 속도 제한을 건다
  if (path === "/api/names" || path === "/api/reported" || path.startsWith("/s/") || path.startsWith("/q/") || path.startsWith("/og/") || path.startsWith("/ghosts/")) {
    if (rateLimited(req, 40, "view")) return html(statePage("너무 빨리 열고 있어요", "1분 뒤에 다시 열어 주세요."), 429);
  }
  if (path === "/api/names") return namesRoute(req);
  if (path === "/api/reported") return reportedRoute(req);
  if (path === "/health") return healthRoute(req);
  if (path === "/cron/warm") return warmRoute(req);
  if (path === "/cal.ics") return calRoute(req);
  if (path.startsWith("/og/")) return ogRoute(path).catch((e) => { console.error("og", e instanceof Error ? e.message : e); return new Response("og failed", { status: 503, headers: { "cache-control": "no-store" } }); });
  const gh = path.match(/^\/ghosts\/([a-z0-9-]+)\/?$/);
  if (gh) return ghostsRoute(gh[1]);
  const q = path.match(/^\/q\/([^/]+)\/?$/);
  if (q) return questionRoute(req, decodeURIComponent(q[1]));
  const m = path.match(/^\/s\/([^/]+)\/([^/]+)\/?$/);
  if (m) return shopRoute(req, decodeURIComponent(m[1]), decodeURIComponent(m[2]));
  return html(statePage("없는 화면이에요", "주소를 다시 확인해 주세요. 처음 화면에서 가게를 찾거나 아래 예시 가게를 열어 보세요.", { links: demoLinks() }), 404);
}
