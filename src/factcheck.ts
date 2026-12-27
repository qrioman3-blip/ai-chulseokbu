// AI 추천 사실 확인: 이번 주 AI들이 이 질문에 댄 가게 이름을 행정안전부 인허가 자료와 맞춰 본다.
// "AI가 추천한 가게가 실제로 이 동네에서 영업 중인가"를 AI마다 센다.
// 원칙: 확인된 것만 말한다. 응답이 없거나 검색 결과가 잘렸으면 '확인 못 함'으로 두고, 이름이 똑같을 때만 같은 가게로 본다.
import { waitUntil } from "@vercel/functions";
import { store } from "./store.js";
import { MODELS, SIDO_ADDRESS, isPanel, licenseServicesFor } from "./config.js";
import type { Region, Results } from "./genrank.js";
import { QuotaError, fetchPage, inRegion, nameScore, toRecord, type LicenseRecord } from "./license.js";
import { REGION_WORDS, coreKeyword, hangulAlias, isPlatformName, normalize, variants } from "./names.js";
import { Running } from "./running.js";

export type FactStatus = "open" | "closed" | "elsewhere" | "similar" | "none" | "other" | "unknown";

export const FACT_LABEL: Record<FactStatus, string> = {
  open: "영업 중 확인",
  closed: "폐업 기록만",
  elsewhere: "이 지역 인허가에 없는 이름",
  similar: "이름 조금 다름",
  none: "인허가 자료에 없음",
  other: "다른 인허가일 수 있음",
  unknown: "확인 못 함",
};

export type FactRow = {
  id: string;
  name: string;
  models: { id: string; rank: number }[];
  status: FactStatus;
  record?: { name: string; address: string; status: string; licensedOn: string; closedOn: string };
  /** elsewhere일 때 같은 이름 가게가 있는 곳 (시군구까지) */
  where?: string;
  /** open일 때 이 지역 안에 같은 이름으로 영업 중인 곳 수 (2 이상이면 어느 곳인지 이름만으로는 모름), similar일 때 같은 상호 수 */
  sameName?: number;
  /** 지점 이름 없이 등록된 체인을 주소의 이 말로 맞췄을 때 */
  byArea?: string;
  /** '자료에 없음'을 낸 이름 맞추기 규칙 판 (규칙이 바뀌면 그 줄만 다시 확인) */
  rule?: number;
};

export type FactCheck = {
  slug: string;
  week: string;
  checkedAt: string;
  rows: FactRow[];
  totals: Record<FactStatus, number>;
  perModel: { model: string; label: string; named: number; counts: Record<FactStatus, number> }[];
  services: string[];
  /** 하루 호출 한도를 다 쓴 인허가 자료와 풀리는 시각(다음 한국 시간 자정) */
  limited?: { services: string[]; until: string };
};

const zero = (): Record<FactStatus, number> => ({ open: 0, closed: 0, elsewhere: 0, similar: 0, none: 0, other: 0, unknown: 0 });

/** 카페 업종인데 빵집 이름이면 제과점영업으로 등록됐을 수 있다 (제과점 인허가는 아직 맞춰 보지 않음) */
const BAKERY = /베이커리|제과|도넛|빵|케이크|bakery|bread|donut/i;

/**
 * 인허가 검색에 쓸 말.
 * full: 괄호와 앞뒤 지역 이름을 뗀 전체 이름("광주예담치과의원" → "예담치과의원"). 전국에서 찾는다.
 * core: 업종 꼬리와 지점 이름까지 뗀 고유한 부분("예담"). 짧아서 전국에선 잘리니 시도 주소로 좁혀 찾는다.
 */
export function factTerms(name: string): { full: string[]; core: string[] } {
  const plain = hangulAlias(name) ?? name.replace(/\(.*?\)/g, " ");
  const vs = variants(plain);
  const full = [...new Set(vs)].filter((t) => t.length >= 4).sort((x, y) => x.length - y.length).slice(0, 1);
  if (!full.length) full.push(normalize(plain));
  // 지점 이름은 띄어 쓴 이름에서 떼고("르에보 서면점" → "르에보"), 지역 이름이 붙어 있으면 전체 이름에서 다시 뗀다
  let c = coreKeyword(plain);
  if (!full[0].includes(c)) c = coreKeyword(full[0]);
  // "카페윈드스톤"처럼 업종 말이 앞에 붙은 이름은 앞도 뗀다
  c = c.replace(/^(카페|커피|헤어|치과)(?=.{2,})/, "");
  // 공식 이름이 띄어 쓰여 있으면("르 에보") 붙여 쓴 말로는 안 걸려서 첫 글자 뺀 말도 쓴다
  const core = c.length < 2 || c === full[0] ? [] : c.length >= 3 ? [c, c.slice(1)] : [c];
  return { full, core };
}

function short(address: string): string {
  // "전남광주통합특별시 목포시 백년대로 319" → "전남광주통합특별시 목포시"
  return address.split(/\s+/).slice(0, 2).join(" ");
}

type Check = { status: FactStatus; record?: LicenseRecord; where?: string; sameName?: number; byArea?: string; rule?: number };

/** 이름 맞추기 규칙 판. 2: 띄어쓰기, 지점 이름, 업종 꼬리만 다른 곳을 '이름 조금 다름'으로 (12/21) */
export const NAME_RULE = 3;
/** '폐업 기록만', '자료에 없음', '다른 인허가'는 규칙이 바뀌면 결과가 달라질 수 있어서 옛 판이면 다시 확인한다 */
const stale = (x: { status: FactStatus; rule?: number }) => (x.status === "closed" || x.status === "none" || x.status === "other") && x.rule !== NAME_RULE;

/** 공공데이터포털은 자료가 큰 쪽일수록 이름 LIKE 검색이 느리다 (12/21 잰 값: 미용업 약 32초, 일반음식점 약 13초, 병원 약 11초, 의원 약 1초) */
const WAIT_MS: Record<string, number> = { beauty_salons: 45_000, general_restaurants: 25_000, hospitals: 20_000 };
const waitFor = (service: string, override?: number) => override ?? WAIT_MS[service] ?? 12_000;

/**
 * 지점 이름을 뗀 상호와 지점 자리: "준오헤어 서면역점" → { brand: "준오헤어", area: "서면" },
 * "르에보센텀점" → { brand: "르에보", area: "센텀" }, "서면 엘오브헤어" → { brand: "엘오브헤어", area: "서면" }.
 * 체인 미용실은 인허가에 지점 이름 없이 "준오헤어"로만 등록된 곳이 많아서, 상호가 같고 주소에 지점 자리가 들어 있으면 같은 곳으로 본다.
 */
export function brandOf(name: string): { brand: string; area?: string; glued: string[] } {
  const plain = (hangulAlias(name) ?? name.replace(/\(.*?\)/g, " ")).trim();
  const tokens = plain.split(/\s+/).filter(Boolean);
  let area: string | undefined;
  // 시도 이름(광주, 부산 …)은 주소 어디에나 들어 있어서 지점 자리로 쓰지 않는다
  const takeArea = (x: string) => { const a = x.replace(/(\d+호)?점$/, "").replace(/역$/, ""); if (a.length >= 2 && !area && !SIDO_WORDS.includes(a)) area = a; };
  // "롯데대전점6"처럼 한 건물 안 매장 번호가 붙은 지점도 지점 자리로 본다
  if (tokens.length > 1 && /점\d*$/.test(tokens[tokens.length - 1])) takeArea(tokens.pop()!.replace(/\d+$/, ""));
  const kept = tokens.filter((t) => {
    if (tokens.length > 1 && REGION_WORDS.includes(t)) { takeArea(t); return false; }
    return true;
  });
  // "카페 델문도", "해지개 카페", "제주당베이커리카페"처럼 업종 말이 앞뒤에 붙은 이름은 떼고 비교한다 ("해지개" = "해지개 카페")
  const lead = (x: string) => {
    const y = x.replace(/^(카페|커피)(?=.{2,})/, "");
    return y.replace(/(?<=.{2,})(베이커리카페|베이커리|카페|커피)$/, "");
  };
  const brand = lead(normalize(kept.join("")));
  // 붙여 쓴 지점("르에보센텀점")은 어디서 끊는지 몰라서 지점 자리 2~4글자를 다 후보로 둔다
  const glued: string[] = [];
  // "성심당본점": 본점은 지점 자리가 아니라 상호 뒤에 붙는 말
  if (!area && /^.{2,}본점$/.test(brand)) glued.push(brand.slice(0, -2));
  if (!area) for (let n = 2; n <= 4; n++) {
    const m = brand.match(new RegExp(`^(.{2,})[가-힣]{${n}}(\\d+호)?점$`));
    if (m) glued.push(m[1]);
  }
  return { brand, area, glued };
}
const SIDO_WORDS = REGION_WORDS.slice(0, 17);

/** 상호 끝에 붙는 업종 말 ("리브아헤어" → "리브아", "인디크(INDEQUE)" → "인디크") */
const GENERIC_TAIL = /(헤어살롱|헤어샵|헤어|hair|살롱|미용실|카페|커피|베이커리)$/i;
function stemOf(s: string): string {
  return normalize(s.replace(/\(.*?\)/g, " ")).replace(GENERIC_TAIL, "");
}

/**
 * 인허가에 띄어쓰기, 지점 이름, 업종 꼬리만 다르게 등록된 곳을 찾을 고유한 말.
 * "리브아헤어남천점" → ["리브아"], "인디크헤어 남포본점" → ["인디크"], "전포 베이진 헤어" → ["전포베이진", "베이진"].
 * 세 글자보다 짧으면 다른 가게가 너무 많이 걸려서 쓰지 않는다.
 */
export function stemsOf(name: string): string[] {
  const plain = (hangulAlias(name) ?? name.replace(/\(.*?\)/g, " ")).trim();
  let tokens = plain.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && /점$/.test(tokens[tokens.length - 1])) tokens = tokens.slice(0, -1);
  const out = new Set<string>();
  const add = (t: string) => { const x = stemOf(t); if (x.length >= 3) out.add(x); };
  const joined = tokens.join("");
  add(joined);
  // 붙여 쓴 지점("리브아헤어남천점"): 지점 자리 2~4글자를 떼 본다
  for (let n = 2; n <= 4; n++) {
    const m = normalize(joined).match(new RegExp(`^(.{3,})[가-힣]{${n}}(본)?점$`));
    // 업종 꼬리("헤어")가 바로 앞에 있을 때만 거기를 상호의 끝으로 본다
    if (m && GENERIC_TAIL.test(m[1])) add(m[1]);
  }
  // 앞에 동네 이름이 붙은 이름("전포 베이진 헤어"): 첫 말을 뗀다
  if (tokens.length > 1) add(tokens.slice(1).join(""));
  return [...out].slice(0, 3);
}

/** 인허가 이름이 AI가 댄 이름과 같은 상호인가 */
function sameBrand(official: string, mine: string): boolean {
  const o = brandOf(official);
  return mine.length >= 2 && (o.brand === mine || o.glued.includes(mine));
}

/** 가게 이름 하나를 인허가 자료에서 확인 */
export async function checkName(name: string, categoryKey: string, region: Region, parent: Region | undefined,
  opts: { fetcher?: typeof fetch; deadline: number; perTryMs?: number; quota?: Map<string, number> }): Promise<Check> {
  const services = licenseServicesFor(categoryKey);
  const fetcher = opts.fetcher ?? fetch;
  const { full, core } = factTerms(name);
  const sido = parent ?? region;
  const prefixes = SIDO_ADDRESS[sido.slug]?.prefixes ?? [];
  let failed = false;
  const recs: LicenseRecord[] = [];
  const search = async (term: string, addr?: string) => {
    const pages = await Promise.all(services.map((sv) =>
      fetchPage(sv.path, term, fetcher, opts.deadline, waitFor(sv.path, opts.perTryMs), addr)
        .then((p) => ({ sv, p }), (e) => {
          if (e instanceof QuotaError) opts.quota?.set(sv.label, e.until);
          return { sv, p: undefined };
        })));
    for (const { sv, p } of pages) {
      if (!p) { failed = true; continue; }
      if (p.total > p.items.length) failed = true; // 100건 넘게 걸려 잘림
      recs.push(...p.items.map((x) => toRecord(x, sv.label)));
    }
  };
  const addrOf = (r: LicenseRecord) => r.roadAddress || r.lotAddress;
  const found = (): Check | undefined => {
    const inside = recs.filter((r) => nameScore(r.name, [name]) >= 100 && inRegion(addrOf(r), region, parent));
    const open = inside.filter((r) => r.open);
    if (open.length) return { status: "open", record: open[0], sameName: new Set(open.map(addrOf)).size };
    if (inside.length) return { status: "closed", record: [...inside].sort((x, y) => (y.closedOn > x.closedOn ? 1 : -1))[0] };
    return undefined;
  };
  for (const t of full) await search(t);
  const hit = found();
  if (hit?.status === "open") return hit;
  // 띄어쓰기가 다른 공식 이름("르 에보")은 전체 이름으로 안 걸려서, 고유한 부분으로 이 시도 안을 한 번 더 찾는다.
  // 폐업 기록이 나와도 여기서 멈추지 않는다: 같은 가게가 이름을 조금 바꿔 다시 등록했을 수 있다
  for (const t of core) for (const pre of prefixes) await search(t, pre);
  const hit2 = found();
  if (hit2?.status === "open") return hit2;
  // 지점 이름 없이 등록된 체인: 상호가 같고 주소에 지점 자리("서면")가 있으면 같은 곳
  const me = brandOf(name);
  const brands = recs.filter((r) => r.open && inRegion(addrOf(r), region, parent) && sameBrand(r.name, me.brand));
  const byArea = me.area ? brands.find((r) => addrOf(r).includes(me.area!)) : undefined;
  if (byArea) return { status: "open", record: byArea, sameName: 1, byArea: me.area };
  // 검색이 끊긴 게 있으면 '폐업'도 '이름 조금 다름'도 '없음'도 말하지 않는다
  if (failed) return { status: "unknown" };
  // 지점 없이 상호만 댔는데("성심당", "커피인터뷰") 같은 상호 매장이 이 지역에서 영업 중이면, 옛 폐업 기록 하나로 '폐업'이라 하지 않는다
  if (hit2 && !(brands.length && !me.area)) return hit2;
  // 상호는 같은데 지점을 이름·주소로 못 맞췄거나, '카페'처럼 앞말만 다른 곳
  if (brands.length) return { status: "similar", record: brands[0], sameName: brands.length, byArea: me.area ? "" : undefined };
  const exact = recs.filter((r) => nameScore(r.name, [name]) >= 100);
  const elsewhere = exact.find((r) => r.open) ?? exact[0];
  const places = new Set(exact.map((r) => short(addrOf(r))));
  if (elsewhere) return { status: "elsewhere", record: elsewhere, where: short(addrOf(elsewhere)) + (places.size > 1 ? ` 등 ${places.size}곳` : "") };
  // 마지막으로, 띄어쓰기나 지점 이름, 업종 꼬리만 다르게 등록된 곳을 고유한 말로 이 시도 안에서 찾는다.
  // 고유한 말이 똑같을 때만 '이름 조금 다름'으로 보고, 검색이 끊기면 '확인 못 함'.
  const searched = new Set([...full, ...core].map((t) => normalize(t)));
  const stems = stemsOf(name);
  for (const t of stems.filter((x) => !searched.has(x))) for (const pre of prefixes) await search(t, pre);
  if (stems.length) {
    const near = recs.filter((r) => r.open && inRegion(addrOf(r), region, parent) && stems.includes(stemOf(r.name)));
    if (near.length) return { status: "similar", record: near[0], sameName: near.length };
    if (failed) return { status: "unknown" };
  }
  if (categoryKey.startsWith("places-cafes") && BAKERY.test(name) && !services.some((x) => x.path === "bakeries")) return { status: "other" };
  return { status: "none" };
}

/** 이번 주 답에서 AI마다 댄 가게 (서비스 이름 뺌, 지금 측정하는 AI만) */
export function namedThisWeek(r: Results) {
  const byId = new Map<string, { id: string; name: string; models: { id: string; rank: number }[] }>();
  for (const resp of r.responses.filter((x) => isPanel(x.model_id))) {
    for (const e of resp.entities) {
      if (isPlatformName(e.name)) continue;
      const x = byId.get(e.id) ?? { id: e.id, name: e.name, models: [] };
      if (!x.models.some((m) => m.id === resp.model_id)) x.models.push({ id: resp.model_id, rank: e.rank ?? 0 });
      byId.set(e.id, x);
    }
  }
  return [...byId.values()];
}

export async function runFactCheck(latest: Results, slug: string, categoryKey: string, region: Region, parent: Region | undefined,
  opts: { fetcher?: typeof fetch; budgetMs?: number; perTryMs?: number; concurrency?: number; prev?: FactCheck } = {}): Promise<FactCheck> {
  const shops = namedThisWeek(latest);
  const deadline = Date.now() + (opts.budgetMs ?? 240_000);
  const quota = new Map<string, number>();
  // 지난번에 확인을 마친 가게는 다시 묻지 않는다 (공공데이터포털이 자주 끊겨서 여러 번에 나눠 채운다)
  const done = new Map((opts.prev?.week === latest.week_start ? opts.prev.rows : []).filter((r) => r.status !== "unknown" && !stale(r)).map((r) => [r.id, r]));
  const rows: FactRow[] = new Array(shops.length);
  let next = 0;
  const worker = async () => {
    while (next < shops.length) {
      const i = next++;
      const s = shops[i];
      const before = done.get(s.id);
      if (before) {
        rows[i] = { ...before, models: s.models };
        continue;
      }
      const nk = nameKey(categoryKey, region, s.name);
      const c = (await getNameCheck(nk)) ?? await checkName(s.name, categoryKey, region, parent, { fetcher: opts.fetcher, deadline, perTryMs: opts.perTryMs, quota })
        .catch(() => ({ status: "unknown" as const }) as Check);
      if (c.status !== "unknown") await saveNameCheck(nk, { ...c, rule: NAME_RULE });
      rows[i] = {
        id: s.id, name: s.name, models: s.models, status: c.status, where: c.where, sameName: c.sameName, byArea: c.byArea, rule: NAME_RULE,
        record: c.record && { name: c.record.name, address: c.record.roadAddress || c.record.lotAddress, status: c.record.detailStatus || c.record.status, licensedOn: c.record.licensedOn, closedOn: c.record.closedOn },
      };
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 6 }, worker));
  const totals = zero();
  for (const r of rows) totals[r.status]++;
  const perModel = MODELS.filter((m) => latest.responses.some((x) => x.model_id === m.id)).map((m) => {
    const mine = rows.filter((r) => r.models.some((x) => x.id === m.id));
    const counts = zero();
    for (const r of mine) counts[r.status]++;
    return { model: m.id, label: m.label, named: mine.length, counts };
  });
  rows.sort((a, b) => b.models.length - a.models.length || order(a.status) - order(b.status));
  return {
    slug, week: latest.week_start, checkedAt: new Date().toISOString(), rows, totals, perModel,
    services: licenseServicesFor(categoryKey).map((s) => s.label),
    ...(quota.size ? { limited: { services: [...quota.keys()], until: new Date(Math.max(...quota.values())).toISOString() } } : {}),
  };
}

const ORDER: FactStatus[] = ["closed", "elsewhere", "none", "similar", "other", "unknown", "open"];
const order = (s: FactStatus) => ORDER.indexOf(s);

// ---- 저장: 주마다 한 번 계산해서 8일 둔다 (공공데이터포털이 느려서 화면을 열 때 계산하지 않는다)

const mem = new Map<string, FactCheck>();
const running = new Running();

const shared = () => store("factcheck-v4");

const keyOf = (slug: string, week: string) => `${slug}|${week}`;

// 가게 이름 하나의 확인 결과는 7일 둔다 (확인을 마친 것만). 같은 가게가 다음 주에 또 불려도 다시 묻지 않는다.
const nameMem = new Map<string, Check>();
const nameKey = (categoryKey: string, region: Region, name: string) => `n|${categoryKey}|${region.slug}|${normalize(name)}`;
async function getNameCheck(k: string): Promise<Check | undefined> {
  const hit = nameMem.get(k) ?? ((await shared()?.get(k).catch(() => undefined)) as Check | undefined);
  if (!hit || stale(hit)) return undefined;
  nameMem.set(k, hit);
  return hit;
}
async function saveNameCheck(k: string, c: Check): Promise<void> {
  nameMem.set(k, c);
  await shared()?.set(k, c, { ttl: 7 * 24 * 3600 }).catch(() => undefined);
}

export async function getFactCheck(slug: string, week: string): Promise<FactCheck | undefined> {
  const k = keyOf(slug, week);
  const hit = mem.get(k) ?? ((await shared()?.get(k).catch(() => undefined)) as FactCheck | undefined);
  if (hit) mem.set(k, hit);
  return hit;
}

export async function saveFactCheck(fc: FactCheck): Promise<void> {
  const k = keyOf(fc.slug, fc.week);
  mem.set(k, fc);
  await shared()?.set(k, fc, { ttl: 8 * 24 * 3600 }).catch(() => undefined);
}

/** 다시 확인할 만큼 시간이 지났나: 아직 '확인 못 함'이 남았으면 5분 뒤 다시 (한 번에 4분까지 돌아서 거의 이어서) */
export function needsRun(fc: FactCheck | undefined, now = Date.now()): boolean {
  if (!fc) return true;
  // 하루 한도에 걸렸으면 한도가 풀릴 때까지 다시 부르지 않는다
  if (fc.limited && now < Date.parse(fc.limited.until)) return false;
  // 이름 맞추기 규칙이 바뀌었으면 '자료에 없음' 줄만 바로 다시 확인한다
  if ((fc.rows ?? []).some(stale)) return true;
  return fc.totals.unknown > 0 && now - Date.parse(fc.checkedAt) > 5 * 60_000;
}

/** 이 질문의 확인을 끝까지(또는 시간 안에서 할 수 있는 만큼) 하고 저장한다. 크론과 화면이 같이 쓴다. */
export async function refreshFactCheck(latest: Results, slug: string, categoryKey: string, region: Region, parent?: Region,
  opts: { fetcher?: typeof fetch; budgetMs?: number } = {}): Promise<FactCheck | undefined> {
  const k = keyOf(slug, latest.week_start);
  if (running.has(k) || !licenseServicesFor(categoryKey).length || !process.env.DATAGOKR_KEY) return undefined;
  running.add(k);
  try {
    const prev = await getFactCheck(slug, latest.week_start);
    if (!needsRun(prev)) return prev;
    const fc = await runFactCheck(latest, slug, categoryKey, region, parent, { ...opts, prev });
    // 하나도 확인 못 했으면 저장하지 않는다 (지난 결과를 덮지 않게)
    if (fc.totals.unknown < fc.rows.length) await saveFactCheck(fc);
    return fc;
  } finally {
    running.delete(k);
  }
}

/** 화면을 그린 뒤 뒤에서 확인을 이어 간다 (응답은 기다리지 않음) */
export function ensureFactCheck(latest: Results, slug: string, categoryKey: string, region: Region, parent: Region | undefined, current: FactCheck | undefined): void {
  if (!needsRun(current)) return;
  const job = refreshFactCheck(latest, slug, categoryKey, region, parent).catch(() => undefined);
  try {
    waitUntil(job);
  } catch {
    /* Vercel 밖(로컬)에서는 그냥 돈다 */
  }
}

export function _resetFactCache() {
  mem.clear();
  nameMem.clear();
  running.clear();
}
