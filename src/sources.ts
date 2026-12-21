// 출처(링크 도메인) → 출석부 종류 → 할 일. 이 표는 앱의 해석이라 화면에 [출석부 해석]으로 표시한다.
// 원칙: 원인을 단정하지 않는다. "이 AI가 링크를 단 곳"과 "거기에 우리 가게 정보가 있는지 확인"까지만 말한다.

export type SourceKind = {
  kind: string;
  label: string;
  action: string;
  check: string;
};

type Rule = SourceKind & { test: (host: string) => boolean };

const is = (...hosts: string[]) => (h: string) => hosts.some((x) => h === x || h.endsWith("." + x));

const RULES: Rule[] = [
  { kind: "place", label: "네이버 플레이스", test: is("map.naver.com", "place.naver.com", "m.place.naver.com", "pcmap.place.naver.com"),
    action: "네이버 플레이스의 영업시간, {offer}, 사진, 소식을 최신으로 맞추기", check: "다음 측정에서 이 AI 링크 제목에 가게 이름이 나오면 링크 도장" },
  { kind: "blog", label: "블로그 글", test: is("blog.naver.com", "m.blog.naver.com", "tistory.com", "brunch.co.kr"),
    action: "제목에 동네 이름과 업종 이름({name})을 넣은 설명 글 올리기", check: "올린 글 주소를 남기면 AI 링크에 나올 때 도장" },
  { kind: "community", label: "동네 카페, 지식iN", test: is("cafe.naver.com", "kin.naver.com"),
    action: "동네 카페나 지식iN 질문에 가게 쪽임을 밝히고 사실 정보로 답하기", check: "링크 제목에 가게 이름이 나오면 도장" },
  { kind: "daangn", label: "당근 비즈프로필", test: is("daangn.com"),
    action: "당근 비즈프로필을 무료로 만들고 소식 올리기", check: "링크 제목에 가게 이름이 나오면 도장" },
  { kind: "kakao", label: "카카오톡 채널", test: is("pf.kakao.com"),
    action: "카카오톡 채널을 열고 소개란 채우기", check: "링크 제목에 가게 이름이 나오면 도장" },
  { kind: "sns", label: "SNS", test: is("instagram.com", "threads.com", "threads.net", "facebook.com", "youtube.com", "youtu.be"),
    action: "가게 SNS 소개에 동네 이름과 업종 이름({name})을 글로 적기", check: "가게 계정 주소가 링크에 나오면 도장" },
  { kind: "medical-dir", label: "병원 찾기 서비스", test: is("my-doctor.io", "modoodoc.com", "doctornow.co.kr", "goodoc.co.kr", "cashdoc.me", "ddocdoc.com", "hidoc.co.kr", "goodhosrank.com", "medifact.kr", "medifact.co.kr"),
    action: "병원 찾기 서비스에서 우리 병원 정보가 맞는지 보고, 틀리면 수정 요청", check: "우리 병원 개별 페이지가 링크에 나오면 도장" },
  { kind: "dental-compare", label: "치과 비교 사이트", test: is("dentstat.com"),
    action: "치과 비교 사이트의 지역 목록에 우리 치과가 있는지, 정보가 맞는지 확인", check: "링크 제목에 가게 이름이 나오면 도장" },
  { kind: "food-dir", label: "맛집 서비스", test: is("diningcode.com", "siksinhot.com", "mangoplate.com", "catchtable.co.kr"),
    action: "맛집 서비스의 우리 가게 정보 확인", check: "링크 제목에 가게 이름이 나오면 도장" },
  { kind: "tour-official", label: "지역 관광 공식 사이트", test: is("visitjeju.net", "visitbusan.net", "visitkorea.or.kr", "korean.visitkorea.or.kr"),
    action: "지역 관광 공식 사이트에 등록하거나 정보 수정 요청", check: "링크 제목에 가게 이름이 나오면 도장" },
  { kind: "travel", label: "여행 서비스", test: is("triple.guide", "trip.com", "hotels.com", "tripsoda.com", "tripadvisor.co.kr", "tripadvisor.com"),
    action: "여행 서비스의 우리 가게 정보 확인", check: "링크 제목에 가게 이름이 나오면 도장" },
  { kind: "public", label: "공공기관, 학회 정보", test: (h) => h.endsWith(".go.kr") || is("hira.or.kr", "kap.or.kr", "kda.or.kr")(h),
    action: "공공기관에 신고된 정보가 홈페이지와 같은지 확인", check: "" },
  { kind: "genrank", label: "GenRank", test: is("genrank.com"), action: "", check: "" },
];

export const OUR_SITE: SourceKind = { kind: "own", label: "우리 홈페이지", action: "홈페이지에 동 이름, 업종 이름({name}), 영업시간, {offer}까지 글로 적기", check: "우리 홈페이지 주소가 링크에 나오면 도장" };
export const OTHER_SHOP: SourceKind = { kind: "other-shop", label: "다른 가게가 직접 쓴 글", action: "이 AI는 가게가 직접 쓴 글(홈페이지, 자체 블로그)을 읽어요. 우리 홈페이지나 블로그에 동네 이름과 업종 이름({name})을 넣은 글 올리기", check: "올린 글 주소를 남기면 AI 링크에 나올 때 도장" };

/** 할 일을 바로 하러 가는 곳 (가게 쪽 관리 화면이 따로 있으면 그곳, 없으면 AI가 링크를 단 사이트) */
export function whereToDo(kind: string, host: string): { href: string; label: string } | undefined {
  switch (kind) {
    case "place": return { href: "https://new.smartplace.naver.com/", label: "네이버 스마트플레이스에서 고치기" };
    case "blog": return { href: "https://blog.naver.com/", label: "네이버 블로그 열기" };
    case "community": return { href: "https://cafe.naver.com/", label: "네이버 카페 열기" };
    case "daangn": return { href: "https://business.daangn.com/", label: "당근 비즈프로필 만들기" };
    case "kakao": return { href: "https://center-pf.kakao.com/", label: "카카오톡 채널 관리자센터 열기" };
    case "sns": case "public": case "genrank": return undefined;
    default: return host && /^[a-z0-9.-]+$/.test(host) ? { href: `https://${host}/`, label: `${host} 열기` } : undefined;
  }
}

/** 할 일 문장의 {name}, {offer}를 업종에 맞는 말로 (치과에 '메뉴', 카페에 '진료 과목'이 나오지 않게) */
export function actionText(text: string, categoryKey: string): string {
  const k = categoryKey;
  const name = k.includes("dental") ? "치과" : k.startsWith("services-health-") ? "병원"
    : k.includes("hair") ? "미용실" : k.startsWith("services-beauty-") ? "시술"
    : k.includes("cafe") ? "카페" : k.startsWith("places-dining") ? "식당" : "업종";
  const offer = k.startsWith("services-health-") ? "진료 과목"
    : k.startsWith("services-beauty-") ? "시술 메뉴와 가격"
    : k.startsWith("places-") ? "메뉴" : "메뉴나 서비스";
  return text.replace(/\{name\}/g, name).replace(/\{offer\}/g, offer);
}

/** 업종을 가리키는 말 (링크 제목이 가게 글인지 볼 때) */
export function categoryWord(categoryKey: string): RegExp | undefined {
  if (categoryKey.includes("dental")) return /치과/;
  if (categoryKey.startsWith("services-health-")) return /(의원|병원|클리닉|한의원)/;
  if (categoryKey.includes("hair")) return /(헤어|미용실|살롱)/;
  if (categoryKey.startsWith("services-beauty-")) return /(네일|피부|뷰티|왁싱|속눈썹)/;
  if (categoryKey.includes("cafe")) return /(카페|커피)/;
  if (categoryKey.startsWith("places-dining")) return /(식당|맛집|레스토랑)/;
  return undefined;
}

/**
 * 표에 없는 사이트(GenRank type "other") 중, 제목에 질문 속 다른 가게 이름이나 업종 말이 있으면
 * 그 가게가 직접 쓴 글로 본다 (예: 다른 치과 블로그 blog.theeasydent.com "광주북구치과추천 l 참편한치과").
 */
export function isOtherShopPage(kind: SourceKind, title: string | null, otherNames: string[], word?: RegExp): boolean {
  if (kind.kind !== "type:other" || !title) return false;
  const t = title.replace(/\s+/g, "");
  return otherNames.some((n) => n.length >= 3 && t.includes(n.replace(/\s+/g, ""))) || (!!word && word.test(t));
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** domain과 GenRank type으로 종류를 정한다. 표에 없으면 GenRank type 그대로 둔다. */
export function classify(domain: string, genrankType: string): SourceKind {
  const h = domain.toLowerCase().replace(/^www\./, "");
  const r = RULES.find((x) => x.test(h));
  if (r) return { kind: r.kind, label: r.label, action: r.action, check: r.check };
  return { kind: "type:" + genrankType, label: TYPE_LABEL[genrankType] ?? genrankType, action: "", check: "" };
}

/** GenRank citations[].type 값 그대로의 한국어 이름 */
export const TYPE_LABEL: Record<string, string> = {
  portal: "포털", social: "SNS", community: "커뮤니티", directory: "디렉터리", shopping: "쇼핑",
  media: "언론", reference: "참고 자료", public: "공공", other: "기타",
};
