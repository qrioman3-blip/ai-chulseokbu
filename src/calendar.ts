// 매주 다시 보러 오게: 가게 출석부를 일요일 아침마다 알려 주는 캘린더 파일(.ics).
// 계정도 저장도 없다. 받은 사람 캘린더 앱에 반복 일정 하나가 생길 뿐이다.

export const SHOP_PATH = /^\/s\/[a-z0-9-]+--[a-z0-9-]+\/[0-9a-f-]{36}$/;

/** 캘린더 글자 규칙: 역슬래시, 쉼표, 세미콜론, 줄바꿈을 막는다 */
function text(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** 한 줄 75바이트 넘으면 접는다 (한글은 3바이트라 글자 중간에서 자르지 않게) */
export function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length ? 74 : 75; // 다음 줄은 앞에 빈칸 하나가 붙는다
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** 다음 일요일 09:00 KST (일요일 9시 전이면 그날) (측정은 일요일 새벽에 끝나고, 07시대에 예시 화면을 미리 받아 둔다) */
export function nextSunday9(now = Date.now()): Date {
  const kst = new Date(now + 9 * 3600e3);
  const dow = kst.getUTCDay();
  const days = dow === 0 && kst.getUTCHours() < 9 ? 0 : 7 - dow;
  const d = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + days, 0, 0, 0));
  return d; // 00:00 UTC = 09:00 KST
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** 사실 확인 화면 주소 /q/<업종--지역> */
export const QUESTION_PATH = /^\/q\/[a-z0-9-]+--[a-z0-9-]+$/;

export function shopCalendar(origin: string, path: string, name: string, now = Date.now()): string {
  const shop = clean(name) || "우리 가게";
  return build(origin + path, `${path.split("/").pop()}@ai-chulseokbu`, `AI 출석부: ${shop}`,
    `이번 주 AI들이 ${shop} 이름을 불렀는지 확인해요. 매주 일요일 새벽 GenRank.com 측정이 끝나면 새 도장이 찍혀요.`, now);
}

/** 사실 확인 화면용: 일요일 아침마다 "이번 주 AI가 댄 곳, 아직 문을 열었나"를 다시 연다 */
export function questionCalendar(origin: string, path: string, name: string, now = Date.now()): string {
  const what = clean(name) || "우리 동네";
  return build(origin + path, `q-${path.split("/").pop()}@ai-chulseokbu`, `AI 출석부: ${what} AI 추천 사실 확인`,
    `이번 주 AI 6개가 댄 ${what} 가게가 지금도 영업 중인지 다시 맞춰 봐요. 매주 일요일 새벽 GenRank.com 측정이 끝나면 새로 확인해요.`, now);
}

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40);

function build(url: string, uid: string, summary: string, desc: string, now: number): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ai-chulseokbu//KO",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp(new Date(now))}`,
    `DTSTART:${stamp(nextSunday9(now))}`,
    "DURATION:PT10M",
    "RRULE:FREQ=WEEKLY;BYDAY=SU",
    `SUMMARY:${text(summary)}`,
    `DESCRIPTION:${text(`${desc}\n${url}`)}`,
    `URL:${url}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${text(summary)}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
