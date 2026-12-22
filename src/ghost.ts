// 폐업 뒤에도 출석: 인허가에 폐업 기록만 있는 가게를, 폐업일 뒤로도 AI가 몇 주나 불렀는지.
// GenRank.com /questions/{slug}/history?entity= 의 최근 8주 points[](주마다 AI별 mentioned, rank)로 센다.
import { isPanel, modelLabel } from "./config.js";
import type { History } from "./genrank.js";
import { addDays } from "./html.js";

export type GhostWeek = { week: string; afterClose: boolean; rank: number | null; models: string[] };
export type Ghost = {
  closedOn: string; // YYYY-MM-DD
  days: number; // 폐업일부터 가장 최근 측정 주까지
  weeks: GhostWeek[]; // 오래된 주부터
  named: number; // 폐업일 뒤 측정 주 중 AI 하나라도 부른 주
  measured: number; // 폐업일 뒤 측정 주
  models: string[]; // 폐업일 뒤 부른 AI (이름)
};

const iso = (ymd: string) => (/^\d{8}$/.test(ymd) ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}` : ymd.slice(0, 10));

export function ghostOf(h: History, entityId: string, closedOn: string): Ghost | undefined {
  const closed = iso(closedOn);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(closed)) return undefined;
  const pts = h.points.filter((p) => p.entity_id === entityId && p.model_id && isPanel(p.model_id));
  // 가게가 안 나온 주는 points에 없을 수 있어서, 주 목록은 최근 측정 주에서 8주를 거꾸로 센다
  const lastWeek = h.meta.week_start ?? pts.map((p) => p.week_start).sort().pop();
  if (!lastWeek || !pts.length) return undefined;
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(lastWeek, -7 * (7 - i)));
  const rows: GhostWeek[] = weeks.map((w) => {
    const hit = pts.filter((p) => p.week_start === w && p.mentioned);
    const ranks = hit.map((p) => p.rank).filter((r): r is number => typeof r === "number");
    return { week: w, afterClose: w > closed, rank: ranks.length ? Math.min(...ranks) : hit.length ? 0 : null, models: hit.map((p) => modelLabel(p.model_id!)) };
  });
  const after = rows.filter((r) => r.afterClose);
  const named = after.filter((r) => r.rank !== null);
  if (!named.length) return undefined;
  return {
    closedOn: closed,
    days: Math.round((Date.parse(lastWeek + "T00:00:00Z") - Date.parse(closed + "T00:00:00Z")) / 86400e3),
    weeks: rows,
    named: named.length,
    measured: after.length,
    models: [...new Set(named.flatMap((r) => r.models))],
  };
}

/** 한 줄: "폐업 기록 199일 뒤인 이번 측정까지, 폐업 뒤 최근 8주 중 6주 AI 답에 나왔어요(Claude)." */
export function ghostLine(g: Ghost): string {
  return `폐업 기록 <b>${g.days}일</b> 뒤인 이번 측정까지, 폐업 뒤 최근 ${g.measured}주 중 <b>${g.named}주</b> AI 답에 나왔어요(${g.models.join(", ")}).`;
}
