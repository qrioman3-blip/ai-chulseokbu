// 가게 이름 맞추기. GenRank 이름("광주 완플란트치과의원"), 인허가 이름("르 에보(LE EVO) 서면점"),
// 링크 제목("완플란트치과의원 광주")이 서로 조금씩 달라서 같은 규칙으로 줄여서 비교한다.

export const REGION_WORDS = [
  "서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남",
  "전북", "전남", "경북", "경남", "제주", "서귀포", "서면", "해운대", "수성", "둔산", "분당", "일산",
];

/** 공백·괄호·기호를 없애고 소문자로. 괄호 안 영문은 따로 별칭으로 뺀다. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/[\s·・,.'"\-_/&]+/g, "")
    .trim();
}

/** "르 에보(LE EVO) 서면점" → ["르에보서면점", "leevo서면점"] 처럼 비교용 이름 여러 개 */
export function variants(name: string): string[] {
  const out = new Set<string>();
  out.add(normalize(name));
  const paren = name.match(/\((.*?)\)/);
  if (paren) {
    out.add(normalize(name.replace(/\(.*?\)/, " " + paren[1] + " ")));
    // "LEEVO Hair Busan Seomyeon (르에보 서면점)"처럼 괄호 안이 따로 쓰는 이름인 경우
    out.add(normalize(paren[1]));
  }
  // 앞뒤 지역 이름 떼기
  for (const v of [...out]) {
    let x = v;
    for (const r of REGION_WORDS) {
      if (x.startsWith(r) && x.length > r.length + 2) x = x.slice(r.length);
      if (x.endsWith(r) && x.length > r.length + 2) x = x.slice(0, -r.length);
    }
    out.add(x);
  }
  return [...out].filter((x) => x.length >= 2);
}

const GENERIC_TAIL = /(치과의원|치과병원|치과|한의원|의원|병원|클리닉|헤어살롱|헤어샵|헤어|미용실|살롱|카페|커피|베이커리)$/;

/** 인허가 검색어: 지역 낱말·지점 이름·업종 꼬리를 떼고 남은 고유한 부분. 너무 짧으면 덜 뗀다. */
export function coreKeyword(name: string): string {
  const tokens = name.replace(/\(.*?\)/g, " ").split(/\s+/).filter(Boolean);
  const kept = tokens.filter((t, i) =>
    tokens.length === 1 || !(REGION_WORDS.includes(t) || (i > 0 && /점$/.test(t))));
  const base = normalize(kept.join("")) || normalize(name);
  let core = base;
  for (let i = 0; i < 3; i++) {
    const next = core.replace(GENERIC_TAIL, "");
    if (next === core || next.length < 2) break;
    core = next;
  }
  return core;
}

/** 바깥은 영어, 괄호 안은 한글인 GenRank 이름이면 괄호 안 한글 이름 ("LEEVO Hair Busan Seomyeon (르에보 서면점)" → "르에보 서면점") */
export function hangulAlias(name: string): string | undefined {
  const paren = name.match(/\((.*?)\)/);
  if (!paren) return undefined;
  const outside = name.replace(/\(.*?\)/g, "");
  return /[가-힣]/.test(paren[1]) && !/[가-힣]/.test(outside) ? paren[1].trim() : undefined;
}

/** 인허가 LIKE 검색에 쓸 말 몇 개. 공식 이름에 띄어쓰기가 있으면("르 에보") 한 글자 뺀 말로도 찾는다.
 * 인허가 이름은 한글이라 괄호 속 한글 이름이 있으면 그걸 먼저 쓴다. */
export function searchTerms(name: string): string[] {
  const out: string[] = [];
  for (const n of [hangulAlias(name), name]) {
    if (!n) continue;
    const core = coreKeyword(n);
    out.push(core);
    if (core.length >= 3) out.push(core.slice(1), core.slice(0, -1));
  }
  return [...new Set(out)].filter((x) => x.length >= 2);
}

/** 지점 이름(서면점 등) */
export function branchOf(name: string): string | undefined {
  const m = name.replace(/\(.*?\)/g, "").match(/([가-힣A-Za-z0-9]{1,6}점)\s*$/);
  return m && !/^(본점)$/.test(m[1]) ? m[1] : undefined;
}

/** 링크 제목이나 답 글에 이 가게 이름이 나오는가 */
export function mentionsShop(text: string | null | undefined, names: string[]): boolean {
  if (!text) return false;
  const t = normalize(text);
  return names.some((n) => variants(n).some((v) => v.length >= 3 && t.includes(v)));
}

/** 가게가 아니라 예약·지도·후기 서비스 이름 ("네이버 예약" 등). AI 답 속 가게 수를 셀 때 뺀다. */
const PLATFORM = /^(네이버|카카오|구글)?\s*(예약|지도|맵|플레이스|톡톡)$|^(카카오맵|굿닥|모두닥|똑닥|강남언니|바비톡|당근|당근마켓|망고플레이트|캐치테이블|다이닝코드|식신|여기어때|야놀자|에어비앤비|인스타그램|유튜브|(제주)?투어패스)$/;
export function isPlatformName(name: string): boolean {
  return PLATFORM.test(name.replace(/\s+/g, " ").trim());
}

/** 업종 말만 넣은 이름 ("치과", "광주 카페 추천"): 가게를 고를 수 없어서 이름을 다시 받는다 */
export function isGenericName(name: string): boolean {
  const t = name.replace(/[\s.,!?~·]/g, "");
  return /^(서울|부산|대구|인천|광주|대전|울산|세종|제주|강남|서면|해운대|애월|우리동네|동네|근처)*(치과|치과의원|병원|의원|한의원|피부과|미용실|헤어샵|헤어살롱|헤어|네일샵|네일|카페|커피숍|커피|식당|맛집|가게)(추천|잘하는곳|어디)*$/.test(t);
}
