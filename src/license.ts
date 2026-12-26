// 행정안전부 지방행정 인허가 조회서비스 (공공데이터포털). 키는 DATAGOKR_KEY 환경변수에만.
// 이 API는 연결이 자주 끊겨서 재시도 + 24시간 캐시(인스턴스 메모리, Vercel Runtime Cache).
// 화면이 이 API를 오래 기다리지 않게 전체 7초 안에서만 찾고, 넘으면 "확인 못 함"으로 둔다.
import { store } from "./store.js";
import { SIDO_ADDRESS, licenseServicesFor } from "./config.js";
import { LICENSE_SEED } from "./license-seed.js";
import { searchTerms, normalize, branchOf, variants } from "./names.js";
import type { Region } from "./genrank.js";

export const LICENSE_BASE = "https://apis.data.go.kr/1741000";

export type LicenseRecord = {
  name: string;
  status: string; // 영업/정상, 폐업 …
  detailStatus: string;
  open: boolean;
  roadAddress: string;
  lotAddress: string;
  licensedOn: string;
  closedOn: string;
  kind: string; // 업태 (치과의원, 일반음식점 …)
  service: string; // 의원, 병원 …
};

export type LicenseLookup =
  | { state: "skipped"; reason: string }
  | { state: "failed"; reason: string; receipt: string[] }
  | { state: "ok"; best?: LicenseRecord; others: LicenseRecord[]; closedSameName: LicenseRecord[]; receipt: string[]; checkedAt?: string; fromCopy?: boolean };

export type Item = Record<string, string>;
const cache = new Map<string, { at: number; items: Item[]; total?: number }>();
const DAY = 24 * 3600 * 1000;
/** 가게 하나를 확인하는 데 쓰는 전체 시간 */
export const LICENSE_BUDGET_MS = 7000;

const shared = () => store("license-v1");

/** 공공데이터포털 하루 호출 한도(개발계정)를 다 쓴 서비스. 한국 시간 자정에 풀린다 */
export class QuotaError extends Error {
  constructor(public service: string, public until: number) {
    super("QUOTA " + service);
  }
}
const limited = new Map<string, number>();

/** 다음 한국 시간 자정 (ms) */
export function nextKstMidnight(now = Date.now()): number {
  const kst = now + 9 * 3600 * 1000;
  return Math.floor(kst / DAY) * DAY + DAY - 9 * 3600 * 1000;
}

async function limitedUntil(service: string, now = Date.now()): Promise<number | undefined> {
  const until = limited.get(service) ?? ((await shared()?.get("quota|" + service).catch(() => undefined)) as number | undefined);
  if (until && until > now) {
    limited.set(service, until);
    return until;
  }
  return undefined;
}

async function markLimited(service: string): Promise<number> {
  const until = nextKstMidnight();
  limited.set(service, until);
  await shared()?.set("quota|" + service, until, { ttl: Math.max(60, Math.ceil((until - Date.now()) / 1000)) }).catch(() => undefined);
  return until;
}

export function _resetQuota() {
  limited.clear();
}

async function fetchItems(service: string, term: string, fetcher: typeof fetch, deadline = Date.now() + LICENSE_BUDGET_MS): Promise<Item[]> {
  return (await fetchPage(service, term, fetcher, deadline)).items;
}

/** 이름 LIKE 검색 한 쪽(최대 100건). total이 100을 넘으면 잘린 결과다. addr를 주면 도로명 주소로 좁힌다. */
export async function fetchPage(service: string, term: string, fetcher: typeof fetch, deadline = Date.now() + LICENSE_BUDGET_MS, perTryMs = 4000,
  addr?: string): Promise<{ items: Item[]; total: number }> {
  const key = process.env.DATAGOKR_KEY;
  if (!key) throw new Error("NO_KEY");
  const ck = service + "|" + term + (addr ? "|" + addr : "");
  const hit = cache.get(ck) ?? ((await shared()?.get(ck).catch(() => undefined)) as { at: number; items: Item[]; total?: number } | undefined);
  if (hit && Date.now() - hit.at < DAY) {
    cache.set(ck, hit);
    return { items: hit.items, total: hit.total ?? hit.items.length };
  }
  // 오늘 한도를 이미 다 썼으면 부르지 않는다 (실패한 호출도 한도를 깎는다)
  const until = await limitedUntil(service);
  if (until) throw new QuotaError(service, until);
  const q = new URLSearchParams({ serviceKey: key, pageNo: "1", numOfRows: "100", returnType: "json" });
  q.set("cond[BPLC_NM::LIKE]", term);
  // 도로명 주소로 좁히기 (짧은 이름이 전국에서 100건 넘게 걸릴 때)
  if (addr) q.set("cond[ROAD_NM_ADDR::LIKE]", addr);
  let lastErr: unknown;
  for (let i = 0; i < 3; i++) {
    const left = deadline - Date.now();
    if (left < 500) break;
    try {
      const res = await fetcher(`${LICENSE_BASE}/${service}/info?${q.toString()}`, { signal: AbortSignal.timeout(Math.min(perTryMs, left)) });
      const text = await res.text();
      if (res.status === 429 || text.includes("LIMITED_NUMBER_OF_SERVICE_REQUESTS")) throw new QuotaError(service, await markLimited(service));
      if (!res.ok) throw new Error("HTTP " + res.status);
      const j = JSON.parse(text) as { response?: { header?: { resultCode?: string }; body?: { totalCount?: number | string; items?: { item?: Item[] | Item } | "" } } };
      if (j.response?.header?.resultCode !== "0") throw new Error("RESULT " + j.response?.header?.resultCode);
      const raw = j.response?.body?.items;
      const items = raw && typeof raw === "object" && raw.item ? (Array.isArray(raw.item) ? raw.item : [raw.item]) : [];
      const total = Number(j.response?.body?.totalCount ?? items.length) || items.length;
      const entry = { at: Date.now(), items, total };
      cache.set(ck, entry);
      await shared()?.set(ck, entry, { ttl: DAY / 1000 }).catch(() => undefined);
      return { items, total };
    } catch (e) {
      if (e instanceof QuotaError) throw e;
      lastErr = e;
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw lastErr ?? new Error("TIMEOUT");
}

/** 도로명 주소 LIKE 검색 한 쪽(최대 100건). 이름 없이 주소만으로 찾아서 느리다(수십 초) → 화면 뒤에서만 부른다. 7일 캐시. */
export async function fetchAddress(service: string, addr: string, fetcher: typeof fetch = fetch, deadline = Date.now() + 60_000, perTryMs = 25_000): Promise<Item[]> {
  const key = process.env.DATAGOKR_KEY;
  if (!key) throw new Error("NO_KEY");
  const ck = "a|" + service + "|" + addr;
  const hit = cache.get(ck) ?? ((await shared()?.get(ck).catch(() => undefined)) as { at: number; items: Item[] } | undefined);
  if (hit && Date.now() - hit.at < 7 * DAY) {
    cache.set(ck, hit);
    return hit.items;
  }
  const until = await limitedUntil(service);
  if (until) throw new QuotaError(service, until);
  const q = new URLSearchParams({ serviceKey: key, pageNo: "1", numOfRows: "100", returnType: "json" });
  q.set("cond[ROAD_NM_ADDR::LIKE]", addr);
  let lastErr: unknown;
  for (let i = 0; i < 2; i++) {
    const left = deadline - Date.now();
    if (left < 1000) break;
    try {
      const res = await fetcher(`${LICENSE_BASE}/${service}/info?${q.toString()}`, { signal: AbortSignal.timeout(Math.min(perTryMs, left)) });
      const text = await res.text();
      if (res.status === 429 || text.includes("LIMITED_NUMBER_OF_SERVICE_REQUESTS")) throw new QuotaError(service, await markLimited(service));
      if (!res.ok) throw new Error("HTTP " + res.status);
      const j = JSON.parse(text) as { response?: { header?: { resultCode?: string }; body?: { items?: { item?: Item[] | Item } | "" } } };
      if (j.response?.header?.resultCode !== "0") throw new Error("RESULT " + j.response?.header?.resultCode);
      const raw = j.response?.body?.items;
      const items = raw && typeof raw === "object" && raw.item ? (Array.isArray(raw.item) ? raw.item : [raw.item]) : [];
      const entry = { at: Date.now(), items };
      cache.set(ck, entry);
      await shared()?.set(ck, entry, { ttl: 7 * DAY / 1000 }).catch(() => undefined);
      return items;
    } catch (e) {
      if (e instanceof QuotaError) throw e;
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("TIMEOUT");
}

/** 이 GenRank 지역 안의 주소인가 */
export function inRegion(address: string, region: Region, parent?: Region): boolean {
  const sido = parent ?? region;
  const rule = SIDO_ADDRESS[sido.slug];
  if (!rule) return false;
  const a = address.trim();
  const pre = rule.prefixes.find((p) => a.startsWith(p));
  if (!pre) return false;
  const rest = a.slice(pre.length).trim();
  if (rule.districts && !parent) {
    // 광주: 통합 뒤 주소엔 옛 전남 시군도 같은 이름으로 나와서 광주 다섯 구만 인정
    if (pre !== "광주광역시" && !rule.districts.some((d) => rest.startsWith(d + " "))) return false;
  }
  if (parent) {
    // 시군구 지역: 이름 낱말이 주소 앞쪽에 있어야 함 (예: "부산진구", "성남시 분당구")
    const words = region.name_ko.split(/\s+/);
    return words.every((w) => rest.includes(w));
  }
  return true;
}

export function toRecord(x: Item, service: string): LicenseRecord {
  const status = x.SALS_STTS_NM ?? "";
  return {
    name: x.BPLC_NM ?? "",
    status,
    detailStatus: x.DTL_SALS_STTS_NM ?? "",
    open: /영업|정상/.test(status) && !/폐업|취소|말소/.test(status),
    roadAddress: x.ROAD_NM_ADDR ?? "",
    lotAddress: x.LOTNO_ADDR ?? "",
    licensedOn: x.LCPMT_YMD ?? "",
    closedOn: x.CLSBIZ_YMD ?? "",
    kind: x.BZSTAT_SE_NM || x.MDLCR_INST_BTP_NM || x.UPTAE_NM || "",
    service,
  };
}

/** 이름이 얼마나 가까운가 (클수록 가까움) */
export function nameScore(official: string, shopNames: string[]): number {
  const o = variants(official);
  let best = 0;
  for (const n of shopNames) {
    for (const v of variants(n)) {
      for (const ov of o) {
        if (ov === v) best = Math.max(best, 100);
        else if (ov.includes(v) || v.includes(ov)) best = Math.max(best, 60 + Math.min(v.length, ov.length));
      }
    }
    const br = branchOf(n);
    if (br && normalize(official).includes(normalize(br))) best += 30;
  }
  return best;
}

const lastGood = new Map<string, LicenseLookup>();
/** 마지막으로 성공한 확인 결과는 35일 둔다. 공공데이터포털이 안 받을 때 날짜와 함께 그 결과를 보여 준다. */
const KEEP_SEC = 35 * 24 * 3600;

export async function lookupLicense(opts: {
  names: string[]; categoryKey: string; region: Region; parent?: Region; fetcher?: typeof fetch; budgetMs?: number; entityId?: string;
}): Promise<LicenseLookup> {
  const services = licenseServicesFor(opts.categoryKey);
  if (!services.length) return { state: "skipped", reason: "이 업종은 인허가 자료를 연결하지 않았어요" };
  if (!process.env.DATAGOKR_KEY) return { state: "skipped", reason: "인허가 키가 설정되지 않았어요" };
  const lk = opts.entityId ? `last|${opts.entityId}` : ["last", opts.categoryKey, opts.region.id, ...opts.names].join("|");
  const fresh = await lookupFresh(opts, services);
  if (fresh.state === "ok") {
    const saved = { ...fresh, checkedAt: new Date().toISOString() };
    lastGood.set(lk, saved);
    await shared()?.set(lk, saved, { ttl: KEEP_SEC }).catch(() => undefined);
    return saved;
  }
  const copy = lastGood.get(lk) ?? ((await shared()?.get(lk).catch(() => undefined)) as LicenseLookup | undefined)
    ?? (opts.entityId ? LICENSE_SEED[opts.entityId] : undefined);
  return copy && copy.state === "ok" ? { ...copy, fromCopy: true } : fresh;
}

async function lookupFresh(opts: {
  names: string[]; categoryKey: string; region: Region; parent?: Region; fetcher?: typeof fetch; budgetMs?: number;
}, services: ReturnType<typeof licenseServicesFor>): Promise<LicenseLookup> {
  const fetcher = opts.fetcher ?? fetch;
  const receipt: string[] = [];
  const found: LicenseRecord[] = [];
  const terms = [...new Set(opts.names.flatMap(searchTerms))].slice(0, 4);
  const deadline = Date.now() + (opts.budgetMs ?? LICENSE_BUDGET_MS);
  let failures = 0;
  // 서비스(의원·병원 등)끼리는 동시에, 한 서비스 안에서는 검색어를 차례로 줄여 가며
  await Promise.all(services.map(async (s) => {
    for (const t of terms) {
      if (Date.now() > deadline - 500) { failures++; break; }
      receipt.push(`${LICENSE_BASE}/${s.path}/info?cond[BPLC_NM::LIKE]=${t}`);
      try {
        const items = await fetchItems(s.path, t, fetcher, deadline);
        const inside = items.map((x) => toRecord(x, s.label))
          .filter((r) => inRegion(r.roadAddress || r.lotAddress, opts.region, opts.parent));
        found.push(...inside);
        // 이 말로 지역 안에서 이름이 맞는 곳을 찾았으면 더 줄여 찾지 않는다
        if (inside.some((r) => nameScore(r.name, opts.names) >= 60)) break;
      } catch {
        failures++;
      }
    }
  }));
  if (!found.length && failures) return { state: "failed", reason: "공공데이터포털 응답을 받지 못했어요", receipt };
  // 같은 가게가 여러 말로 두 번 잡힐 수 있어 이름+주소로 하나만
  const uniq = [...new Map(found.map((r) => [r.name + "|" + (r.roadAddress || r.lotAddress) + "|" + r.licensedOn, r])).values()];
  const scored = uniq.map((r) => ({ r, s: nameScore(r.name, opts.names) + (r.open ? 5 : 0) }))
    .filter((x) => x.s >= 60)
    .sort((a, b) => b.s - a.s || (b.r.licensedOn > a.r.licensedOn ? 1 : -1));
  const best = scored.find((x) => x.r.open)?.r;
  const others = scored.map((x) => x.r).filter((r) => r !== best && r.open);
  const closedSameName = scored.map((x) => x.r).filter((r) => !r.open);
  return { state: "ok", best, others, closedSameName, receipt };
}

export function _resetLicenseCache(all = true) {
  cache.clear();
  if (all) lastGood.clear();
}
