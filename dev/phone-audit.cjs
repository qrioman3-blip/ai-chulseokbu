// 휴대폰 폭에서 화면을 실제로 열어 재는 점검: 가로 넘침, 가장 작은 글자, 버튼·입력 칸 높이, 첫 화면에 보이는 것.
// 로컬 서버(npm run dev)를 띄운 뒤: node dev/phone-audit.cjs [기준 주소]
// 결과는 README '디자인과 휴대폰'의 실측표에 옮긴다.
const { chromium } = require("playwright");

const BASE = process.argv[2] || "http://localhost:5173";
const PAGES = [
  ["첫 화면", "/"],
  ["사실 확인 (제주 카페)", "/q/places-cafes--jeju"],
  ["12개 지역 모아 보기", "/ghosts/places-cafes"],
  ["가게 출석부 (완플란트)", "/s/services-health-dental--gwangju/a22c10b4-f137-4d56-bd83-051a5ff4d910"],
];

(async () => {
  const b = await chromium.launch();
  const rows = [];
  for (const width of [390, 360]) {
    const ctx = await b.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p = await ctx.newPage();
    for (const [label, path] of PAGES) {
      await p.goto(BASE + path, { waitUntil: "networkidle" });
      const m = await p.evaluate(() => {
        const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
        // 글자가 직접 들어 있는 요소만 (숨긴 것 빼고)
        const texts = [...document.querySelectorAll("body *")].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
        const sizes = texts.map((e) => parseFloat(getComputedStyle(e).fontSize));
        const body = texts.filter((e) => e.closest("main") && !e.closest("small, .tag, .gwk, .led, sup, .st, .sq")).map((e) => parseFloat(getComputedStyle(e).fontSize));
        const controls = [...document.querySelectorAll("button, select, input:not([type=hidden]), .btn")].filter(vis).map((e) => e.getBoundingClientRect().height);
        const h1 = document.querySelector("h1");
        return {
          overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
          minFont: Math.min(...sizes),
          bodyMin: body.length ? Math.min(...body) : null,
          controlMin: controls.length ? Math.min(...controls) : null,
          h1: h1 ? parseFloat(getComputedStyle(h1).fontSize) : null,
        };
      });
      rows.push({ width, label, path, ...m });
    }
    await ctx.close();
  }
  await b.close();
  console.log("| 화면 | 폭 | 가로 넘침 | 본문 가장 작은 글자 (도장 숫자, 작은 주석 빼고) | 버튼·입력 칸 가장 낮은 높이 | 제목 글자 |");
  console.log("|---|---|---|---|---|---|");
  for (const r of rows) {
    console.log(`| ${r.label} | ${r.width}px | ${r.overflow}px | ${r.bodyMin ?? "-"}px | ${r.controlMin === null ? "-" : Math.round(r.controlMin) + "px"} | ${r.h1 ?? "-"}px |`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
