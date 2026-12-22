// 화면에 쓰는 이름표와 고정 규칙. 숫자는 여기서 만들지 않는다.

export const GENRANK_BASE = "https://www.genrank.com/api/v2";
export const GENRANK_SITE = "https://www.genrank.com";
/** 이 앱의 공개 주소 (og:image, canonical은 절대 주소여야 해서) */
export const SITE = process.env.SITE_ORIGIN ?? "https://ai-chulseokbu.vercel.app";

/** 지역 지수 패널 6개. 순서 = 화면 순서. 이름은 사장님이 아는 이름으로. */
export const MODELS: { id: string; label: string; short: string }[] = [
  { id: "serpapi/naver-ai-overview", label: "네이버 AI 브리핑", short: "브리핑" },
  { id: "serpapi/naver-ai-mode", label: "네이버 AI탭", short: "AI탭" },
  { id: "serpapi/google-ai-overview", label: "구글 AI 개요", short: "구글" },
  { id: "openai/gpt-6-luna", label: "ChatGPT", short: "GPT" },
  { id: "google/gemini-3.5-flash-lite", label: "Gemini", short: "Gemini" },
  { id: "anthropic/claude-haiku-5.5", label: "Claude", short: "Claude" },
];

/** 지금 지역 패널에 있는 AI인가 (퇴역한 bing-copilot, google-ai-mode는 화면에서 뺀다) */
export const isPanel = (id: string) => MODELS.some((m) => m.id === id);

export function modelLabel(id: string): string {
  return MODELS.find((m) => m.id === id)?.label ?? id;
}

/** 시도 슬러그 → 인허가 주소 앞부분. 광주·전남은 2026년 통합 뒤 주소가 바뀌어서 구 이름까지 본다. */
export const SIDO_ADDRESS: Record<string, { prefixes: string[]; districts?: string[] }> = {
  seoul: { prefixes: ["서울특별시"] },
  busan: { prefixes: ["부산광역시"] },
  daegu: { prefixes: ["대구광역시"] },
  incheon: { prefixes: ["인천광역시"] },
  gwangju: {
    prefixes: ["광주광역시", "전남광주통합특별시"],
    districts: ["동구", "서구", "남구", "북구", "광산구"],
  },
  daejeon: { prefixes: ["대전광역시"] },
  ulsan: { prefixes: ["울산광역시"] },
  sejong: { prefixes: ["세종특별자치시"] },
  gyeonggi: { prefixes: ["경기도"] },
  gangwon: { prefixes: ["강원특별자치도", "강원도"] },
  chungbuk: { prefixes: ["충청북도"] },
  chungnam: { prefixes: ["충청남도"] },
  jeonbuk: { prefixes: ["전북특별자치도", "전라북도"] },
  jeonnam: { prefixes: ["전라남도", "전남광주통합특별시"] },
  gyeongbuk: { prefixes: ["경상북도"] },
  gyeongnam: { prefixes: ["경상남도"] },
  jeju: { prefixes: ["제주특별자치도"] },
};

/** GenRank 업종 키 → 행정안전부 인허가 조회서비스. 없는 업종은 인허가 확인을 건너뛴다. */
export const LICENSE_SERVICES: { match: RegExp; services: { path: string; label: string }[] }[] = [
  // 병원 쪽 업종 (안경원·난임 등 일부는 의원·병원 등록이 아닐 수 있어 못 찾으면 "확인 못 함"으로 둔다)
  { match: /^services-health-(?!opticians|checkup)/, services: [
    { path: "clinics", label: "의원" }, { path: "hospitals", label: "병원" } ] },
  { match: /^services-beauty-(hair|nails|skincare|lashes|waxing)$/, services: [{ path: "beauty_salons", label: "미용업" }] },
  // GenRank '카페 및 베이커리': 빵집은 제과점영업으로 따로 등록된다
  { match: /^places-cafes$/, services: [
    { path: "rest_cafes", label: "휴게음식점" }, { path: "general_restaurants", label: "일반음식점" }, { path: "bakeries", label: "제과점" } ] },
  { match: /^places-dining/, services: [{ path: "general_restaurants", label: "일반음식점" }] },
];

export function licenseServicesFor(categoryKey: string) {
  return LICENSE_SERVICES.find((r) => r.match.test(categoryKey))?.services ?? [];
}

/** 데모 세 쌍(12/13 주 실제 데이터로 고름). */
export const DEMOS = [
  { region: "gwangju", category: "services-health-dental", name: "광주 완플란트치과의원", entity: "a22c10b4-f137-4d56-bd83-051a5ff4d910", note: "광주 치과" },
  { region: "busan", category: "services-beauty-hair", name: "르에보 서면점", entity: "702088f8-6379-47ac-bb0d-e2d46e966355", note: "부산 미용실" },
  { region: "jeju", category: "places-cafes", name: "윈드스톤", entity: "61ed3cd1-d4c7-4821-8281-92fa4c539c6c", note: "제주 카페" },
];

/** 전국 모아 보기: 업종 하나를 여러 지역에서 같이 맞춰 본다 (지역 순서대로 화면에 나옴). 서울은 시 전체 질문이 없어 구 넷. */
export const GHOST_SETS: Record<string, { label: string; regions: string[] }> = {
  "places-cafes": { label: "카페", regions: ["seoul-gangnam", "seoul-mapo", "seoul-jongno", "seoul-seongdong", "busan", "daegu", "incheon", "gwangju", "daejeon", "ulsan", "sejong", "jeju"] },
};
