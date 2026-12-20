// 로컬 개발 서버: public/ 정적 파일 + 나머지는 src/routes.ts. (배포는 Vercel 함수가 같은 route를 씀)
import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";

// .env가 있으면 읽는다 (README의 `cp .env.example .env` 다음 `npm run dev`). 이미 셸에 있는 값이 먼저.
try {
  process.loadEnvFile(path.resolve(import.meta.dirname, "../.env"));
} catch { /* .env 없음 */ }
const { route } = await import("../src/routes.js");

const PORT = Number(process.env.PORT ?? 5173);
const PUB = path.resolve(import.meta.dirname, "../public");
const TYPES: Record<string, string> = { ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const file = path.join(PUB, path.normalize(url.pathname));
  if (file.startsWith(PUB) && url.pathname !== "/") {
    try {
      const body = await fs.readFile(file);
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
      res.end(body);
      return;
    } catch { /* 정적 파일 아님 */ }
  }
  const r = await route(new Request(url, { headers: req.headers as Record<string, string> }));
  res.writeHead(r.status, Object.fromEntries([...(r.headers as unknown as Iterable<[string, string]>)]));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
