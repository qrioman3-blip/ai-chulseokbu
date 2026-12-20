// GenRank API v2 클라이언트. 키는 서버 환경변수에만 있고 화면·로그에 나가지 않는다.
import { GENRANK_BASE } from "./config.js";
import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { getCache } from "@vercel/functions";

export class GenRankError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export type Quota = { limit?: number; remaining?: number; reset?: string };
export type Receipt = { path: string; generatedAt?: string; stale: boolean };

type Entry = { etag?: string; body: unknown; at: number; stale: boolean; freshUntil?: number };
/** 공유 캐시에 남겨 두는 기간. 새로 받을 때가 지나도 지우지 않고, 한도가 막히면 이 사본으로 보여 준다. */
const KEEP_SEC = 35 * 24 * 3600;
/** 하루 한도를 다 쓴 뒤 풀릴 때까지는 GenRank에 다시 묻지 않는다 */
let quotaBlockedUntil = 0;
const memory = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry>>();
export const lastQuota: Quota = {};

function diskDir(): string | undefined {
  return process.env.GENRANK_DISK_CACHE || undefined; // 로컬 개발에서만 (한도 아끼기)
}

async function readDisk(key: string): Promise<Entry | undefined> {
  const dir = diskDir();
  if (!dir) return undefined;
  try {
    const raw = await fs.readFile(path.join(dir, key + ".json"), "utf8");
    return JSON.parse(raw) as Entry;
  } catch {
    return undefined;
  }
}

async function writeDisk(key: string, e: Entry) {
  const dir = diskDir();
  if (!dir) return;
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, key + ".json"), JSON.stringify(e));
}

/** Vercel Runtime Cache: 함수 인스턴스끼리 같이 쓰는 지역 캐시. 로컬에선 없음. */
function shared() {
  if (!process.env.VERCEL) return undefined;
  try {
    return getCache({ namespace: "genrank-v2" });
  } catch {
    return undefined;
  }
}

/** 가장 최근 일요일(KST) 날짜 */
export function currentWeekStart(now = Date.now()): string {
  const kst = new Date(now + 9 * 3600 * 1000);
  kst.setUTCDate(kst.getUTCDate() - kst.getUTCDay());
  return kst.toISOString().slice(0, 10);
}

/** 이번 주 응답은 다음 일요일 06:00 KST까지, 측정이 늦어 지난주 것이면 1시간만 둔다 */
export function ttlForWeek(weekStart: string | null | undefined, now = Date.now()): number {
  const cur = currentWeekStart(now);
  if (!weekStart || weekStart < cur) return 3600;
  const next = new Date(cur + "T06:00:00+09:00").getTime() + 7 * 24 * 3600 * 1000;
  return Math.max(900, Math.floor((next - now) / 1000));
}

/** 화면 영수증에 쓰는 경로. 키는 헤더로만 보내니 경로에는 없다. */
export function buildPath(route: string, params: Record<string, string | number | undefined>) {
  const q = new URLSearchParams({ language: "ko" });
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  return `${route}?${q.toString()}`;
}

/** 한 번 받은 응답은 인스턴스 안에서 다시 쓰고, ETag로 바뀐 게 없으면 304만 받는다. */
export async function grGet<T>(route: string, params: Record<string, string | number | undefined> = {},
  opts: { maxAgeMs?: number; weekly?: boolean } = {}): Promise<{ data: T; receipt: Receipt }> {
  const p = buildPath(route, params);
  const key = crypto.createHash("sha1").update(p).digest("hex");
  const maxAge = opts.maxAgeMs ?? 10 * 60 * 1000;
  let cached = memory.get(key) ?? (await readDisk(key));
  const fresh = (e?: Entry) => !!e && (!!diskDir() || Date.now() < (e.freshUntil ?? e.at + maxAge));
  if (!fresh(cached)) {
    const sc = shared();
    const fromShared = sc ? ((await sc.get(key).catch(() => undefined)) as Entry | undefined) : undefined;
    if (fromShared) cached = fromShared;
  }
  if (fresh(cached)) {
    memory.set(key, cached!);
    return { data: cached!.body as T, receipt: receiptOf(p, cached!) };
  }
  if (Date.now() < quotaBlockedUntil) {
    if (cached) return staleCopy(key, p, cached);
    throw new GenRankError(429, "DAILY_QUOTA", "오늘 GenRank 조회 한도를 다 썼어요");
  }
  if (!inflight.has(key)) {
    inflight.set(key, fetchEntry(p, cached).finally(() => inflight.delete(key)));
  }
  const e = await inflight.get(key)!;
  if (e.stale) return staleCopy(key, p, e);
  const week = (e.body as { meta?: Meta; week_start?: string })?.week_start ?? (e.body as { meta?: Meta })?.meta?.week_start;
  const freshSec = opts.weekly ? ttlForWeek(week) : Math.floor(maxAge / 1000);
  e.freshUntil = Date.now() + freshSec * 1000;
  memory.set(key, e);
  await writeDisk(key, e).catch(() => undefined);
  await shared()?.set(key, e, { ttl: Math.max(freshSec, KEEP_SEC), tags: ["genrank"] }).catch(() => undefined);
  return { data: e.body as T, receipt: receiptOf(p, e) };
}

/** 저장해 둔 사본을 "오래된 자료"로 보여 주고, 10분 동안은 다시 묻지 않는다 (공유 캐시는 그대로 둠) */
function staleCopy<T>(key: string, p: string, e: Entry): { data: T; receipt: Receipt } {
  const s: Entry = { ...e, stale: true, freshUntil: Date.now() + 10 * 60 * 1000 };
  memory.set(key, s);
  return { data: s.body as T, receipt: receiptOf(p, s) };
}

function receiptOf(p: string, e: Entry): Receipt {
  const meta = (e.body as { meta?: { generated_at?: string } })?.meta;
  return { path: p, generatedAt: meta?.generated_at, stale: e.stale };
}

async function fetchEntry(p: string, cached?: Entry, retried = false): Promise<Entry> {
  const key = process.env.GENRANK_API_KEY;
  if (!key) throw new GenRankError(500, "NO_KEY", "GENRANK_API_KEY가 없어요");
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, Accept: "application/json" };
  if (cached?.etag) headers["If-None-Match"] = cached.etag;
  let res: Response;
  try {
    res = await fetch(GENRANK_BASE + p, { headers, signal: AbortSignal.timeout(15000) });
  } catch {
    if (cached) return { ...cached, stale: true };
    throw new GenRankError(503, "NETWORK", "GenRank에 연결하지 못했어요");
  }
  readQuota(res.headers);
  if (res.status === 304 && cached) return { ...cached, at: Date.now(), stale: false };
  if (res.status === 429 && !retried) {
    // 분당 한도: 몇 초만 기다리면 풀리는 경우 한 번 더
    const wait = Number(res.headers.get("retry-after") ?? "0");
    if (wait > 0 && wait <= 8) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      return fetchEntry(p, cached, true);
    }
  }
  if (!res.ok) {
    // 하루 한도: Retry-After가 길면(분 단위 이상) 그날 한도를 다 쓴 것
    const retryAfter = Number(res.headers.get("retry-after") ?? "0");
    const daily = res.status === 429 && retryAfter > 60;
    if (daily) quotaBlockedUntil = Date.now() + retryAfter * 1000;
    if (cached) return { ...cached, stale: true }; // 저장해 둔 사본으로 보여 준다
    if (daily) throw new GenRankError(429, "DAILY_QUOTA", "오늘 GenRank 조회 한도를 다 썼어요");
    let code = "HTTP_" + res.status;
    try {
      const j = (await res.json()) as { error?: { code?: string } };
      code = j?.error?.code ?? code;
    } catch { /* 본문 없음 */ }
    throw new GenRankError(res.status, code, messageFor(res.status));
  }
  const body = await res.json();
  return {
    etag: res.headers.get("etag") ?? undefined,
    body,
    at: Date.now(),
    stale: res.headers.get("x-genrank-stale") === "true",
  };
}

function readQuota(h: Headers) {
  const n = (v: string | null) => (v == null ? undefined : Number(v));
  const lim = n(h.get("x-quota-limit"));
  if (lim !== undefined) lastQuota.limit = lim;
  const rem = n(h.get("x-quota-remaining"));
  if (rem !== undefined) lastQuota.remaining = rem;
  const reset = h.get("x-quota-reset");
  if (reset) lastQuota.reset = reset;
}

function messageFor(status: number) {
  if (status === 429) return "GenRank 조회 한도에 걸렸어요. 잠시 뒤 다시 열어 주세요.";
  if (status === 404) return "GenRank에 없는 질문이나 가게예요.";
  if (status === 503) return "GenRank가 잠시 쉬는 중이에요.";
  return "GenRank 응답을 받지 못했어요.";
}

/** 테스트에서 캐시를 비운다. */
export function _resetCache() {
  memory.clear();
  quotaBlockedUntil = 0;
}

// ---- 응답 모양 (쓰는 칸만) ----
export type Meta = { week_start?: string | null; measured_at?: string | null; generated_at?: string; region_id?: string | null };
export type Region = { id: string; slug: string; level: string; parent_id: string | null; name_ko: string; leaves: { key: string; published: boolean; weeks_measured: number }[] };
export type Category = { key: string; name_ko: string; children?: Category[] };
export type QuestionSummary = { id: string; slug: string; text: string; region_id: string; status: string; first_measured_week?: string; weeks_measured?: number; gate?: { published: boolean; entities: number; models_agreeing: number; weeks: number } };
export type EntityRef = { id: string; slug: string; name: string; rank?: number; role?: string };
export type Citation = { url: string; domain: string; title: string | null; type: string };
export type ResponseItem = { model_id: string; measured_at: string; week_start: string; response_text: string | null; entities: EntityRef[]; citations: Citation[]; status: string };
export type Cell = { entity_id: string; model_id: string; trials: number; mentions: number; mean_rank: number | null };
export type Results = {
  meta: Meta;
  question: { id: string; slug: string; text: string; region_id: string; categories: string[] };
  week_start: string;
  models: { model_id: string; name: string; weight: number }[];
  responses: ResponseItem[];
  cells_4w?: { from_week: string; to_week: string; cells: Cell[] };
  entities: { id: string; slug: string; name: string }[];
};
export type History = { meta: Meta; entities: { id: string; name: string }[]; points: { week_start: string; entity_id: string; model_id: string | null; mentioned: boolean; rank: number | null }[] };
export type Entity = { id: string; slug: string; name: string; aliases: string[]; website: string | null; region_id: string | null; type?: string; categories?: { key: string; name_ko: string }[]; score_summary?: { inclusion_rate_4w: number; trials_4w: number; mentions_4w: number } };
export type Overview = { meta: Meta; entity: Entity & { description?: string; region?: { slug: string; name_ko: string } }; regions: { region_slug: string; category_key: string; question_id: string; rank: number; score: number; week_start: string }[] };
export type Run = { week_start: string; scope: string; status: string; completed_at: string | null };

// ---- 경로별 호출 ----
const DAY = 24 * 3600 * 1000;
export const api = {
  regions: () => grGet<{ regions: Region[] }>("/regions", {}, { maxAgeMs: DAY }),
  categories: () => grGet<{ categories: Category[] }>("/categories", {}, { maxAgeMs: DAY }),
  runs: () => grGet<{ runs: Run[] }>("/runs", { scope: "regional" }, { maxAgeMs: 30 * 60 * 1000 }),
  categoryQuestions: (key: string, regionId: string) =>
    grGet<{ questions: QuestionSummary[] }>(`/categories/${encodeURIComponent(key)}/questions`, { region_id: regionId }, { maxAgeMs: DAY }),
  search: (q: string, regionId: string) =>
    grGet<{ entities: Entity[] }>("/entities/search", { q, region_id: regionId }, { maxAgeMs: DAY }),
  results: (slug: string, regionId: string, week?: string) =>
    grGet<Results>(`/questions/${encodeURIComponent(slug)}/results`, { region_id: regionId, week },
      week ? { maxAgeMs: 30 * DAY } : { maxAgeMs: 30 * 60 * 1000, weekly: true }),
  history: (slug: string, regionId: string, entityId: string, weeks = 8) =>
    grGet<History>(`/questions/${encodeURIComponent(slug)}/history`, { region_id: regionId, entity: entityId, weeks }, { maxAgeMs: 30 * 60 * 1000, weekly: true }),
  overview: (id: string, regionId: string) =>
    grGet<Overview>(`/entities/${encodeURIComponent(id)}/overview`, { region_id: regionId }, { maxAgeMs: 30 * 60 * 1000, weekly: true }),
};
