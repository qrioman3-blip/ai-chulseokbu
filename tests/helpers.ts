import { readFileSync } from "node:fs";
import path from "node:path";
import type { History, Overview, Region, Results } from "../src/genrank.js";

const dir = path.resolve(import.meta.dirname, "../fixtures");
export const fx = <T>(name: string): T => JSON.parse(readFileSync(path.join(dir, name), "utf8")) as T;

export const WAN = "a22c10b4-f137-4d56-bd83-051a5ff4d910";
export const weeks = (): Results[] =>
  ["2026-12-13", "2026-12-06", "2026-11-29", "2026-11-22"].map((w) => fx<Results>(`gwangju-dental.results_${w}.json`));
export const history = () => fx<History>("gwangju-dental.history-wan.json");
export const overview = () => fx<Overview>("wan.overview.json");
export const regions = () => fx<{ regions: Region[] }>("regions.json").regions;
