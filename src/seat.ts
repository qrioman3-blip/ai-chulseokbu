// 같은 자리: 인허가 도로명 주소(길 이름 + 건물 번호)가 같은 다른 영업 기록.
// 폐업한 가게 자리에 지금 어떤 가게가 영업 중인지, 새로 연 가게 자리에 예전에 어떤 가게가 있었는지 찾고,
// 그 이름들을 AI가 이 질문 답에서 몇 주 불렀는지 센다.
// 주소만으로 찾는 공공데이터포털 검색은 수십 초 걸려서 화면을 그린 뒤 뒤에서 하고, 7일 둔다.
import { waitUntil } from "@vercel/functions";
import { licenseServicesFor } from "./config.js";
import { QuotaError, fetchAddress, nameScore, toRecord, type LicenseRecord } from "./license.js";
import { MODELS, isPanel } from "./config.js";
import { store } from "./store.js";
import type { Results } from "./genrank.js";
import { Running } from "./running.js";

/** "제주특별자치도 제주시 한경면 일주서로 4611, 지하1층" → "제주특별자치도 제주시 한경면 일주서로 4611" (층·호·동 이름 뺌) */
export function roadKey(addr: string): string {
  let s = (addr ?? "").replace(/\([^)]*\)/g, " ");
  s = s.split(",")[0].replace(/\(.*$/, "");
  return s.replace(/\s+/g, " ").trim();
}

/** 도로명 주소인가 (지번 주소로는 도로명 검색을 못 한다) */
export function isRoad(addr: string): boolean {
  return /(로|길)\s?\d/.test(roadKey(addr));
}

/** 쉼표 뒤 층·호 ("지하1층", "1층 101호"). 없으면 "" */
export function unitOf(addr: string): string {
  const i = (addr ?? "").indexOf(",");
  // "1~2층 제1호"와 "1,2층 제1호"처럼 구분 기호만 다른 건 같은 층·호로 본다
  return i < 0 ? "" : addr.slice(i + 1).replace(/\([^)]*\)/g, "").replace(/\(.*$/, "").replace(/[^0-9A-Za-z가-힣]/g, "");
}
const sameUnit = (a: string, b: string) => !unitOf(a) || !unitOf(b) || unitOf(a) === unitOf(b);
const ymdNum = (s: string) => Number((s ?? "").replace(/\D/g, "").slice(0, 8)) || 0;

export type Seat = { key: string; records: LicenseRecord[]; complete: boolean; checkedAt: string;
  /** 공공데이터포털 하루 한도로 못 찾은 서비스가 있으면 한도가 풀리는 때 (ms) */
  limitedUntil?: number };

const shared = () => store("seat-v1");
const mem = new Map<string, Seat>();
const running = new Running();
const lastErrors = new Map<string, string[]>();
const seatKey = (categoryKey: string, key: string) => `${categoryKey}|${key}`;

/** 저장해 둔 자리 기록 (없으면 undefined) */
export async function getSeat(categoryKey: string, addr: string): Promise<Seat | undefined> {
  const key = roadKey(addr);
  if (!key) return undefined;
  const k = seatKey(categoryKey, key);
  const hit = mem.get(k) ?? ((await shared()?.get(k).catch(() => undefined)) as Seat | undefined);
  if (hit) mem.set(k, hit);
  return hit;
}

/** 상태 확인용: 메모리와 공유 저장소에 이 주소 기록이 있는지 (/health?seat=) */
export async function probeSeat(categoryKey: string, addr: string) {
  const k = seatKey(categoryKey, roadKey(addr));
  const st = shared();
  let sh: string;
  try {
    const v = (await st?.get(k)) as Seat | undefined;
    sh = !st ? "no-store" : v ? `hit ${v.records.length} ${v.complete}` : "miss";
  } catch (e) {
    sh = "error " + (e instanceof Error ? e.message.slice(0, 120) : "");
  }
  return { key: k, mem: mem.has(k), shared: sh, running: running.has(k), errors: lastErrors.get(roadKey(addr)) };
}

/** 업종의 인허가 서비스(휴게음식점·일반음식점·제과점 등)마다 같은 주소를 찾아 모은다 */
export async function lookupSeat(categoryKey: string, addr: string, opts: { fetcher?: typeof fetch; budgetMs?: number } = {}): Promise<Seat> {
  const key = roadKey(addr);
  const deadline = Date.now() + (opts.budgetMs ?? 120_000);
  let complete = true;
  const records: LicenseRecord[] = [];
  const errors: string[] = [];
  await Promise.all(licenseServicesFor(categoryKey).map(async (s) => {
    try {
      const items = await fetchAddress(s.path, key, opts.fetcher, deadline);
      records.push(...items.map((x) => toRecord(x, s.label)).filter((r) => roadKey(r.roadAddress) === key));
    } catch (e) {
      complete = false;
      errors.push(`${s.path}: ${e instanceof QuotaError ? "quota" : e instanceof Error ? e.message.slice(0, 80) : "error"}`);
    }
  }));
  lastErrors.set(key, errors);
  const uniq = [...new Map(records.map((r) => [r.name + "|" + r.licensedOn + "|" + r.service, r])).values()];
  const seat: Seat = { key, records: uniq, complete, checkedAt: new Date().toISOString() };
  const k = seatKey(categoryKey, key);
  // 하나도 못 받았으면 저장하지 않는다 (다음에 다시)
  if (complete || uniq.length) {
    mem.set(k, seat);
    await shared()?.set(k, seat, { ttl: (complete ? 7 : 1) * 24 * 3600 }).catch(() => undefined);
  }
  return seat;
}

/** 아직 기록이 없는 주소를 화면 뒤에서 찾는다 (한 번에 max개) */
export function ensureSeats(categoryKey: string, addrs: string[], max = 4): void {
  const todo = [...new Set(addrs.map(roadKey).filter(Boolean))].filter((k) => !running.has(seatKey(categoryKey, k))).slice(0, max);
  if (!todo.length || !process.env.DATAGOKR_KEY) return;
  const job = (async () => {
    await Promise.all(todo.map(async (key) => {
      const k = seatKey(categoryKey, key);
      if (running.has(k)) return;
      running.add(k);
      try {
        const have = await getSeat(categoryKey, key);
        if (!have?.complete) await lookupSeat(categoryKey, key, { budgetMs: 240_000 });
      } catch {
        /* 다음 요청에서 다시 */
      } finally {
        running.delete(k);
      }
    }));
  })();
  try {
    waitUntil(job);
  } catch {
    /* Vercel 밖(로컬)에서는 그냥 돈다 */
  }
}

/**
 * 사람이 적은 주소에서 길 이름 + 건물 번호만: "대전 중구 대종로 480, 2층" → "대종로 480", "대흥로 121번길 5" → "대흥로121번길 5".
 * 시·구는 사람마다 줄여 적어서(대전/대전광역시) 인허가 주소와 글자로 맞지 않으니 빼고, 지역은 찾은 뒤 GenRank 지역으로 거른다.
 */
export function roadOf(input: string): string {
  let t = (input ?? "").replace(/\([^)]*\)/g, " ").split(",")[0];
  t = t.replace(/(로|길)\s+(\d+(?:번|번안)?길)/g, "$1$2").replace(/\s+/g, " ").trim();
  const m = [...t.matchAll(/([가-힣A-Za-z0-9·.]*[가-힣](?:로|길))\s?(\d{1,5}(?:-\d{1,4})?)(?![\d-])/g)].at(-1);
  return m ? `${m[1]} ${m[2]}` : "";
}

const roadStoreKey = (road: string) => "road:" + road;
const roadRunning = new Running();

/** 길 이름 + 건물 번호로 찾아 둔 기록 (전국, 지역은 화면에서 거름) */
export async function getRoad(categoryKey: string, road: string): Promise<Seat | undefined> {
  return road ? getSeat(categoryKey, roadStoreKey(road)) : undefined;
}

/** 길 이름 + 건물 번호로 이 업종 인허가를 모두 찾는다. 주소 끝이 정확히 이 길·번호인 기록만 (480이 4801에 걸리지 않게) */
export async function lookupRoad(categoryKey: string, road: string, opts: { fetcher?: typeof fetch; budgetMs?: number } = {}): Promise<Seat> {
  const deadline = Date.now() + (opts.budgetMs ?? 120_000);
  let complete = true;
  let limitedUntil: number | undefined;
  const records: LicenseRecord[] = [];
  await Promise.all(licenseServicesFor(categoryKey).map(async (s) => {
    try {
      const items = await fetchAddress(s.path, road, opts.fetcher, deadline);
      // 한 번에 100건까지만 와서, 100건이 꽉 차면 빠진 기록이 있을 수 있다
      if (items.length >= 100) complete = false;
      records.push(...items.map((x) => toRecord(x, s.label)).filter((r) => { const k = roadKey(r.roadAddress); return k === road || k.endsWith(" " + road); }));
    } catch (e) {
      complete = false;
      if (e instanceof QuotaError) limitedUntil = Math.max(limitedUntil ?? 0, e.until);
    }
  }));
  const uniq = [...new Map(records.map((r) => [r.name + "|" + r.licensedOn + "|" + r.service + "|" + r.roadAddress, r])).values()];
  const seat: Seat = { key: road, records: uniq, complete, checkedAt: new Date().toISOString(), limitedUntil };
  const k = seatKey(categoryKey, roadStoreKey(road));
  // 한도에 막혀 하나도 못 찾았으면 '한도' 표시만 잠깐 둔다 (화면이 '찾는 중'에서 멈추지 않게)
  if (complete || uniq.length || limitedUntil) {
    mem.set(k, seat);
    const ttl = complete ? 7 * 24 * 3600 : uniq.length ? 24 * 3600 : Math.max(60, Math.ceil(((limitedUntil ?? 0) - Date.now()) / 1000));
    await shared()?.set(k, seat, { ttl }).catch(() => undefined);
  }
  return seat;
}

/** 주소 찾기를 화면 뒤에서 (이미 도는 중이면 그대로) */
export function ensureRoad(categoryKey: string, road: string): void {
  const k = seatKey(categoryKey, roadStoreKey(road));
  if (!road || roadRunning.has(k) || !process.env.DATAGOKR_KEY) return;
  roadRunning.add(k);
  const job = lookupRoad(categoryKey, road, { budgetMs: 200_000 }).catch(() => undefined).finally(() => roadRunning.delete(k));
  try {
    waitUntil(job);
  } catch {
    /* 로컬 */
  }
}

const differ = (a: string, b: string) => nameScore(a, [b]) < 60;

/**
 * 폐업한 가게 자리에서 지금 영업 중인 다른 가게 (최근에 연 곳부터).
 * 같은 건물의 다른 층·호와 헷갈리지 않게, 층·호가 둘 다 적혀 있으면 같아야 하고 폐업한 뒤에 허가받은 곳만.
 */
export function nowAt(closed: { name: string; address?: string; closedOn?: string }, seat: Seat): LicenseRecord[] {
  return seat.records.filter((r) => r.open && differ(r.name, closed.name)
    && sameUnit(r.roadAddress, closed.address ?? "") && ymdNum(r.licensedOn) >= ymdNum(closed.closedOn ?? ""))
    .sort((a, b) => (b.licensedOn > a.licensedOn ? 1 : -1));
}

/** 이 가게 자리에 예전에 있던 다른 가게: 같은 층·호에서, 이 가게가 허가받기 전(한 달 여유)에 문 닫은 곳 (최근에 닫은 곳부터) */
export function beforeAt(me: { name: string; roadAddress: string; licensedOn: string }, seat: Seat): LicenseRecord[] {
  const limit = ymdNum(me.licensedOn) ? ymdNum(me.licensedOn) + 100 : Infinity; // +100 = 대략 한 달 뒤 (YYYYMMDD)
  return seat.records.filter((r) => !r.open && r.closedOn && differ(r.name, me.name) && sameUnit(r.roadAddress, me.roadAddress) && ymdNum(r.closedOn) <= limit)
    .sort((a, b) => (b.closedOn > a.closedOn ? 1 : -1));
}

export type SeatWeek = { week: string; named: boolean; rank?: number; models: string[]; /** 그 주 AI 답에서 이 이름으로 잡힌 GenRank 가게 id */ id?: string };

/** 이름 하나를 주마다 AI 답에서 찾는다. 인허가 이름과 AI가 댄 이름이 같거나, 세 글자 이상 겹치면 같은 가게로 본다 */
export function namedWeeks(name: string, results: Results[]): SeatWeek[] {
  return results.map((r) => {
    let rank: number | undefined;
    let id: string | undefined;
    const models: string[] = [];
    for (const resp of r.responses) {
      if (!isPanel(resp.model_id)) continue;
      const hit = resp.entities.find((e) => nameScore(name, [e.name]) >= 63);
      if (!hit) continue;
      models.push(MODELS.find((m) => m.id === resp.model_id)?.label ?? resp.model_id);
      if (hit.rank && (rank === undefined || hit.rank < rank)) rank = hit.rank;
      id ??= hit.id;
    }
    return { week: r.week_start, named: models.length > 0, rank, models, id };
  });
}
