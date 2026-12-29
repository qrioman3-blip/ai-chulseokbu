# AI 출석부

AI가 추천한 동네 가게를 정부 인허가 자료와 한 곳씩 맞춰, 폐업 기록만 남은 가게를 AI가 몇 주째 부르는지, **그 자리에 지금 어떤 가게가 영업 중인지**까지 매주 따라가는 휴대폰 웹앱입니다. 배포 https://ai-chulseokbu.vercel.app

> 12월 27일 측정, 카페 질문 12개 지역([/ghosts/places-cafes](https://ai-chulseokbu.vercel.app/ghosts/places-cafes)): 인허가와 맞춰 본 481곳 중 18곳은 폐업 기록만 있는데, 18곳 모두 최근 8주에도 AI 답에 나왔습니다. 주소로 다시 찾으니 **8곳은 그 자리에서 지금 다른 이름의 가게가 영업 중**이고, 그 지금 이름 8개 중 7개는 8주 동안 AI 답에 한 번도 안 나왔습니다.

| 문 닫은 가게 (폐업일) | 같은 자리 지금 (허가일) | 8주 중 AI가 부른 주: 옛 이름 / 지금 이름 |
|---|---|---|
| 풍뉴가, 대전 (2024.02.05) | 풍류 소제 (2024.02.07) | 8 / 1 |
| 우리동네소금빵, 인천 (2023.12.28) | 텐퍼센트 인천앨리웨이점 (2024.02.05) | 7 / 0 |
| 차담정, 인천 (2022.04.28) | 롤롤 (2026.09.08) | 2 / 0 |

폐업 한 달 안에 허가가 난 자리는 이름만 바꾼 같은 가게일 수도 있다고 화면에 적습니다. 코드: `src/seat.ts` `nowAt()`, `beforeAt()`, `namedWeeks()`.

- 쓰는 사람: ① 문 닫은 가게 자리에 새로 연 가게 사장님. 우리 가게 이름으로 찾으면 [같은 자리 출석부](https://ai-chulseokbu.vercel.app/s/places-cafes--jeju/4259b7bb-f1e6-4bc2-825d-847d85d5003e#seat)에 옛 이름과 우리 이름의 8주 도장이 나란히 나오고, 바로 아래 옛 가게 지도 폐업 알리기. ② 손님: 일요일 새벽 측정 뒤, 가기 전에 AI가 댄 곳 중 문 닫은 곳을 봄.
- 만든 사람(최성지): 광주에서 자랐고, 아빠가 전통시장 상인회장이라 동네 가게가 손님을 놓치는 걸 가까이서 봤습니다.
- 데이터: GenRank.com API v2(매주 일요일 측정), 행정안전부 지방행정 인허가 조회서비스.

## 바로 실행

```
npm ci
cp .env.example .env   # GENRANK_API_KEY, DATAGOKR_KEY
npm test               # 키 없이 fixtures/의 실제 응답으로
npm run typecheck
npm run dev            # http://localhost:5173
```

배포는 Vercel, 환경변수 `GENRANK_API_KEY`, `DATAGOKR_KEY`(공공데이터포털 인허가 6종), `CRON_SECRET`.

## 다른 점

| | 흔한 AI 추천 점검, 가기 전 폐업 확인 | AI 출석부 |
|---|---|---|
| 넣는 것 | 우리 가게 이름, 또는 AI 답 하나 | 지역과 업종(질문 하나) |
| 결과 | 언급률·순위, 또는 그 가게가 문 닫았는지 | 문 닫은 가게 자리에 지금 누가 있는지, AI가 그 자리를 옛 이름과 지금 이름 중 무엇으로 몇 주째 부르는지 |
| 근거 | AI 답, 지도 검색 | 인허가 이름 검색 + 도로명 주소 검색(같은 건물 번호, 같은 층), 폐업일·허가일 |

## 쓴 GenRank.com API

`src/genrank.ts`, 기준 주소 `https://www.genrank.com/api/v2`, `{slug}` = `{업종 키}--{지역}`.

| 경로 | 쓰는 곳 | 읽는 칸 |
|---|---|---|
| `GET /questions/{slug}/results` (`?week=`로 8주) | 사실 확인 대상, 출석 도장, 지난주 비교 | `responses[].entities[]`, `rank`, `citations[]` |
| `GET /questions/{slug}/history?entity=&weeks=8` | 폐업 뒤에도 AI가 부른 주 | `points[].rank`, `mentioned` |
| `GET /entities/{id}/overview` | 지역 순위 | `regions[].rank` |
| `GET /entities/search`, `/regions`, `/categories`, `/runs` | 가게 찾기, 지역·업종 목록, 최신 측정 주 | `entities[]` |

화면마다 GenRank.com 원래 페이지로 링크: 질문 `/ko-kr/q/{slug}`, 가게 `/ko-kr/e/{slug}`, 업종 `/ko-kr/c/{업종}/r/{지역}`.

## 빈 결과, 느린 응답, 오류

| 상황 | 화면 |
|---|---|
| 가게 이름이 최근 4주 AI 답에 없음 | 자동 완성에 "이 이름은 없어요"와 다음 할 일 |
| 이 지역에 그 업종 질문이 없음 | 이 지역에서 묻는 업종 목록 |
| 사실 확인·주소 검색이 아직 안 끝남 | "확인하는 중", 남은 곳 수, 다시 확인하는 때 |
| 느린 응답 | GenRank 15초, 공공데이터 회마다 `AbortSignal.timeout`, 넘으면 저장해 둔 사본이나 "2~4분 뒤 다시" |
| 하루 한도, 연결 실패 | 사본을 "오래된 자료"로, 공공데이터는 몇 시에 풀리는지 |

문구는 `src/routes.ts` `failPage()`, `statePage()`.

## 주소와 공유 그림

`src/routes.ts` `route()`가 주소를 나누고, 화면 함수마다 그 화면 결과로 제목·설명·`og:image`(1200×630, `src/og.ts`)를 `layout()`에 넘깁니다.

```ts
// src/views/facts.ts factPage() → src/html.ts layout()이 <title>, meta description, og:image, canonical로
layout({ title: `AI가 추천한 ${place} ${category}, 실제로 문을 열었을까? | AI 출석부`, ogImage: `/og/q/${slug}.png?w=${week}`, canonical: `/q/${slug}`, … })
// shopPage(), ghostsPage()도 그 화면 값으로
layout({ title: `${p.entity.name} AI 출석부`, ogImage: `/og/s/${slug}/${p.entity.id}.png?w=…`, … })
layout({ title: `AI가 아직 부르는 문 닫은 ${o.label}, ${t.regions}개 지역 | AI 출석부`, ogImage: `/og/ghosts/${o.categoryKey}.png?w=…`, … })
```

| 주소 | 화면 | 공유 그림 |
|---|---|---|
| `/q/{업종}--{지역}` 예 [/q/places-cafes--jeju](https://ai-chulseokbu.vercel.app/q/places-cafes--jeju) | `factPage` 사실 확인 | `/og/q/{…}.png` |
| `/s/{업종}--{지역}/{가게 id}` | `shopPage` 가게 출석부, 같은 자리 | `/og/s/{…}/{id}.png` |
| `/ghosts/{업종}` 예 [/ghosts/places-cafes](https://ai-chulseokbu.vercel.app/ghosts/places-cafes) | `ghostsPage` 12개 지역 | `/og/ghosts/{업종}.png` |
| `/sitemap.xml`, `/robots.txt`, `/cal.ics` | 사실 확인 주소 전부, 일요일 알림 | |

## 결과 다음 한 걸음, 다시 오는 이유

| 누가 | 화면에서 바로 이어 하는 일 |
|---|---|
| 손님 | 맞지 않는 곳마다 지도 앱의 그 가게를 엶(`src/views/next.ts` `mapActs()`) |
| 새로 연 가게 사장님 | 같은 자리 출석부 아래 옛 가게 폐업 알리기, 우리 가게 스마트플레이스·구글 비즈니스 프로필 등록(`seatLedger()`) |
| 다시 오는 이유 | 지도에 알린 가게를 휴대폰이 기억(`aic-rep`)했다가 다음 측정 뒤 첫 화면에서 AI가 아직 부르는지(`/api/reported`), 일요일 알림(`/cal.ics`) |

```ts
// src/views/next.ts mapActs()
<p class="acts" data-rep="${slug}|${id}"><a href="https://map.naver.com/p/search/${q}">네이버 지도에서 폐업 알리기</a>
<a href="https://www.google.com/maps/search/?api=1&query=${q}">구글 지도에서 폐업 수정 제안</a></p>
```

## 디자인과 휴대폰

종이 출석부: 흰 종이 바탕, 먹색 글자, 인주색 순서 도장, Wanted Sans. 그라데이션, 유리, 이모지, 색 띠 카드, 숫자 상자 격자는 안 쓰고 숫자는 문장과 표 안에. 스타일(`public/style.css`)은 HTML 안에, 모든 화면에 `<meta name="viewport" content="width=device-width,initial-scale=1">`.

```css
:root{--paper:#FBFBF9;--ink:#17202D;--ink2:#4E5A6B;--rule:#D7DFE8;--red:#C9362A;--blue:#2F5D8A;--cream:#F4F1EA}
@media (min-width:980px){.cols{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}} /* 기본은 휴대폰 한 칸 */
@media (max-width:480px){.led{min-width:0}.led .st{width:21px;height:21px}} /* 8주 도장 줄이 한 화면에 */
.btn{width:100%;padding:15px} .field select,.field input{min-height:44px;font-size:17px}
```

휴대폰 첫 화면을 390×844로 열어 잰 배치(`dev/phone-audit.cjs --map`, y는 위에서 px):

```
y    0  머리줄 59px      'AI' 인주 도장 + AI 출석부 | 출처: GenRank.com 12월 27일(일) 측정
y   81  제목 28px/900    문 닫은 가게, AI는 아직 부르고 있을까?
y  162  설명 15px        한 문장 (두 줄)
y  223  첫 카드 19px/900 그 자리엔 지금 풍류 소제, AI는 아직 풍뉴가 (+ 근거 숫자,
                         GenRank.com 질문·가게 링크) ← 고르기 전에 첫 결과
y  486  고르기           지역·업종 칸 44px+, 화면 폭 버튼 '이 동네 AI 추천 사실 확인'
y  722  바로 보기 칩     예시 질문 셋 + 12개 지역 문 닫은 카페
──────  y 844 첫 화면 끝: 결과 카드, 고르기, 버튼, 바로 보기까지
```

첫 화면, 사실 확인, 12개 지역, 가게 출석부를 390·360px에서 잰 값: 가로 넘침 0px, 본문 가장 작은 글자 11px, 버튼·입력 칸 44px 이상.

<p><img src="docs/home.jpg" width="300" alt="휴대폰 첫 화면 390px"> <img src="docs/ghost-jeju.jpg" width="300" alt="폐업 뒤 8주 도장 줄과 지도 링크"></p>

## 하는 일

두 갈래입니다. 질문 하나에 AI가 댄 가게 전부를 사실 확인하고, 사장님 가게 하나를 AI별로 따라갑니다.

### 1. AI 추천 사실 확인 (`/q/{업종}--{지역}`)

AI가 이번 주 그 질문에 댄 가게를 행정안전부 인허가 자료와 이름으로 맞춰, 영업 중인지, 폐업 기록만 있는지, 이 지역에는 없는 이름인지, 인허가 자료에 없는지 AI별로 셉니다. 근거로 인허가 주소와 폐업일을 같이 보여 줍니다. 검색이 하나라도 끊기면 폐업이라고 하지 않고 "확인 못 함"으로 두고 다시 확인합니다.

2026년 12월 20일 측정 예: 제주 카페 및 베이커리 질문에서 AI 답에 나온 55곳 중 29곳이 제주에서 영업 중으로 확인됐고 3곳은 폐업 기록만 있었습니다. Claude가 1번째로 댄 '울트라 마린'은 2026년 6월 4일 폐업 기록만 있고, 폐업 뒤 최근 8주 중 6주 AI 답에 나왔습니다. 광주 치과에서 Claude가 댄 이한치과의원은 광주 인허가에 같은 이름이 없고 경기도 성남시 등에만 있었습니다. 그런데 병원 찾기 사이트에는 광주 서구 주소로 나오고, 그 주소의 인허가 이름은 다른 치과였습니다. 인허가와 다른 이름을 쓰는 곳이 있어서, 이런 곳은 '광주에 없다'가 아니라 '이 지역 인허가에 없는 이름'으로만 적습니다.

![제주 카페 및 베이커리 사실 확인 화면: 55곳 중 29곳 영업 중, AI별 표, 맞지 않는 곳 14곳](docs/facts-jeju.jpg)

### 2. 우리 가게 출석부 (`/s/{업종}--{지역}/{가게 id}`)

1. 지역, 업종, 가게 이름을 넣으면 최근 8주 동안 AI마다 우리 가게 이름을 불렀는지 출석 도장으로 보여 줍니다. 도장 숫자는 그 주 그 AI 답 속 순서입니다.
2. AI가 우리 가게를 소개한 문장을 답 원문에서 그대로 보여 줍니다. 틀린 영업시간이나 진료 과목이 있으면 바로 보입니다.
3. 안 불러 준 AI마다, 최근 4주 동안 그 AI가 같은 질문에 링크를 단 곳을 종류별로 세고(네이버 플레이스, 블로그, 비교 사이트, 공공기관 등) 거기서 확인할 일을 적어 줍니다. 그 AI가 대신 부른 곳이 폐업 기록만 있거나 이 지역 인허가에 없는 이름이면 옆에 표시합니다.
4. 사장님이 글이나 홈페이지 주소를 남기면, 그 주소가 AI 답 링크에 나온 주에 링크 도장을 찍습니다. 주소는 저장하지 않고 화면 주소에만 붙습니다.
5. 행정안전부 인허가 자료로 가게 주소와 영업 상태를 확인하고, 같은 이름의 폐업 기록이 있으면 알려 줍니다.
6. 이름이 한 번도 안 나온 가게는, 그 동네 같은 업종에서 AI들이 링크를 단 곳 체크리스트로 이번 주 할 일을 정리합니다.
7. 일요일 아침 캘린더 알림(.ics)을 넣거나 화면 주소를 저장해 두면, 다음 주에 다시 열 때 지난번 본 주 이후 바뀐 AI가 맨 위에 나옵니다.

![광주 완플란트치과의원 출석부: 이름을 대는 AI 5개 중 3개, GenRank 지역 순위 2위, AI별 8주 도장, 안 불러 준 AI가 읽은 곳](docs/shop.jpg)

### 3. 같은 자리 (`src/seat.ts`, `src/views/seat.ts`)

폐업 기록만 있는 가게는 인허가 도로명 주소에서 층·호를 뺀 '길 이름 + 건물 번호'로 업종의 인허가 자료(카페면 휴게음식점, 일반음식점, 제과점)를 다시 찾습니다. 같은 층·호에서 폐업일 뒤에 허가받아 영업 중인 다른 이름이 있으면 사실 확인과 12개 지역 화면의 그 줄에 "같은 자리 지금"으로 붙이고, 그 새 이름을 AI가 최근 8주 중 몇 주 불렀는지 셉니다. 반대로 가게 출석부와 0번 화면에서는 우리 가게 주소에서 먼저 문 닫은 가게를 찾아, AI가 이 자리를 옛 이름과 우리 이름 중 무엇으로 불렀는지 8주 도장 두 줄로 보여 줍니다. 주소만으로 찾는 검색은 수십 초 걸려서 화면을 먼저 그리고 뒤에서(`waitUntil`) 찾은 뒤 7일 둡니다. 다른 층이나 폐업 전부터 있던 가게는 같은 자리로 치지 않습니다.

## 지금은, 출석부로는

| | 지금은 | 출석부로는 |
|---|---|---|
| 사장님 | AI 앱을 하나씩 열어 물어보고, 우리 가게가 없으면 왜 없는지 모른 채 넘어감 | 일요일 측정 뒤 맞지 않는 곳과 AI들이 링크를 단 곳을 보고, 할 일 하나와 우리 가게 출석 도장으로 이어짐 |
| 손님 | AI가 댄 가게가 문을 닫았는지 모르고 찾아감 | 맞지 않는 곳을 미리 보고 지도 앱에서 바로 확인 |
| 확인 방법 | 지도 앱에서 한 곳씩 검색 | 질문 하나의 모든 가게를 인허가 자료와 이름으로 맞추고 근거(주소, 폐업일)를 붙임 |

## 숫자 표시

화면의 숫자 옆에는 출처 표시가 붙습니다. 누르면 어느 API 응답의 어느 칸에서 왔는지 보입니다.

| 표시 | 뜻 |
|---|---|
| GenRank 숫자 | GenRank.com API 응답 값을 그대로 씀 |
| 출석부 계산 | API 응답을 이 앱이 센 값 (분모, 겹친 가게 수 등) |
| 출석부 묶음 | 링크 주소를 이 앱 규칙(`src/sources.ts`)으로 종류별로 묶은 값 |
| 출석부 해석 | 할 일 문장. AI 답이 바뀐다는 약속이 아님 |
| 공공데이터 | 행정안전부 지방행정 인허가 조회서비스 값 |

각 가게 화면 끝 "이 숫자 확인"에 그 화면을 만든 API 호출 경로와 생성 시각이 모두 나옵니다.

분모 규칙: 최근 4주 동안 이 질문에 어느 가게 이름도 대지 않은 AI는 분모에서 뺍니다. 광주 치과에서는 네이버 AI 브리핑이 글에 링크만 달고 가게 이름은 대지 않아서 "5개 중 몇 개"로 셉니다. 이 AI는 링크 도장으로 따로 봅니다.

## 화면별 API 칸

| 화면 | 값 | GenRank API v2 | 칸 |
|---|---|---|---|
| 첫 화면 | 예시 질문 셋의 사실 확인 카드, 맞지 않는 곳 목록 | 사실 확인과 같은 값 | |
| 첫 화면 | 이름 나온 가게 수, AI 한 개에서만 나온 수 | `/questions/{slug}/results` | `responses[].entities[]` |
| 출석부 | 주별 도장 (8주) | `/questions/{slug}/results?week=` (8주, 못 받은 주는 `/history?entity=`) | `entities[].rank` |
| 출석부 | 지난주 비교, 링크 도장, 소개 문장 | `/questions/{slug}/results?week=` (4주) | `entities[].rank`, `citations[]`, `response_text` |
| 출석부 | GenRank 지역 순위 | `/entities/{id}/overview` | `regions[].rank` |
| 처방 | AI별 링크 종류와 수 | `/questions/{slug}/results?week=` (4주) | `citations[].domain`, `type` |
| 0번 가게 | 4주간 이름 나온 가게 수 (고르기 화면과 같은 셈) | `/questions/{slug}/results?week=` (4주) | `responses[].entities[]` |
| 가게 찾기 | 이름 검색 | `/entities/search` | `entities[]` |
| 다시 보기 | 지난번 본 주(`?seen=`) 이후 바뀐 AI | 출석부 도장과 같은 값 | `entities[].rank` |
| 다시 보기 | 일요일 09:00 반복 알림 (`/cal.ics`) | 호출 없음 | |
| 사실 확인 | AI별로 댄 가게와 인허가 확인 결과 | `/questions/{slug}/results` + 행정안전부 인허가 조회서비스(의원, 병원, 미용업, 휴게음식점, 일반음식점, 제과점) | `responses[].entities[]`, `BPLC_NM`, `SALS_STTS_NM`, `ROAD_NM_ADDR`, `CLSBIZ_YMD` |
| 같은 자리 | 폐업한 가게 주소의 지금 가게, 우리 가게 주소의 옛 가게, 두 이름을 AI가 부른 주 | 행정안전부 인허가 조회서비스 도로명 주소 검색 `cond[ROAD_NM_ADDR::LIKE]` + `/questions/{slug}/results?week=` (8주) | `BPLC_NM`, `LCPMT_YMD`, `CLSBIZ_YMD`, `responses[].entities[].name`, `rank` |

`{slug}`는 `{업종 키}--{지역 슬러그}`입니다. 지역 패널 AI 6개만 씁니다(측정이 끝난 옛 AI는 뺌).

## 구조

- TypeScript, 프레임워크 없음. Vercel 서버 함수 하나(`api/app.ts`)가 HTML을 서버에서 그립니다. 자바스크립트가 꺼져 있어도 모든 숫자와 표가 보이고, `public/app.js`는 자동 완성, 업종 목록 바꾸기, 체크리스트 요약, 지난번 본 질문 기억, 결과 보내기만 합니다.
- `src/genrank.ts` GenRank 클라이언트: 재시도(429면 Retry-After 만큼 한 번), ETag, 실패하면 이전 응답을 "오래된 자료"로 표시하고 보여 줌.
- `src/ledger.ts` 출석부 계산, `src/sources.ts` 링크 종류 규칙, `src/names.ts` 가게 이름 맞추기, `src/license.ts` 인허가 조회, `src/factcheck.ts` AI 추천 사실 확인, `src/ghost.ts` 폐업 뒤에도 출석, `src/views/next.ts` 결과 다음 한 걸음, `src/calendar.ts` 일요일 알림.
- 함수는 Vercel 서울 리전(`icn1`)에서 돕니다. 공공데이터포털과 가까워야 느린 조회가 덜 끊깁니다.
- 휴대폰 먼저, 980px 이상에서는 2단.
- 링크 미리보기 그림(`og:image`, 1200×630 PNG)은 화면마다 따로 그립니다(`src/og.ts`, `@vercel/og`). 가게 화면은 AI별 이번 주 도장, 사실 확인 화면은 "몇 곳 중 몇 곳 영업 중"이 보여서 카카오톡이나 문자로 주소를 보내면 열기 전에 결과가 보입니다. 그림을 그릴 때는 느린 인허가 조회를 하지 않습니다.
- 데이터를 보여 주는 곳마다 그 데이터가 나온 GenRank.com 페이지(질문 `/ko-kr/q/…`, 가게 `/ko-kr/e/…`, 업종 순위 `/ko-kr/c/…/r/…`)로 가는 링크를 답니다. 머리의 "출처: GenRank.com"도 그 화면의 원래 페이지로 갑니다.

## 캐시와 호출 한도

GenRank는 매주 일요일 새벽에 측정합니다. 그래서

- 최신 주 응답은 다음 일요일 06:00(KST)까지 캐시합니다. 지난 주 응답은 바뀌지 않으니 30일 둡니다.
- 캐시는 메모리, Vercel Runtime Cache, CDN(`Cache-Control: s-maxage`) 세 겹입니다. 새로 받을 때가 지나도 사본은 35일 남겨 두고, 하루 한도가 막히면 그 사본을 "오래된 자료"로 표시해 보여 줍니다. 한도가 막힌 뒤에는 풀릴 때까지 GenRank에 다시 묻지 않습니다.
- 매일 07:10(KST) Vercel Cron이 예시 가게 3곳을 미리 받아 두고, 예시 질문 셋의 사실 확인을 돌립니다(`/cron/warm`, `CRON_SECRET`이 맞을 때만).
- 사실 확인은 화면을 열 때 계산하지 않습니다. 공공데이터포털 이름 검색이 느리고(12/21 잰 값: 미용업 약 30초, 일반음식점 약 13초, 의원 약 1초) 연결이 자주 끊겨서, 처음 열면 응답을 보낸 뒤 뒤에서 확인을 시작하고 결과를 8일 둡니다. 확인을 마친 가게 이름은 7일 두고 다시 묻지 않으며, 못 한 곳은 5분 뒤 다시 엽니다. 답이 없거나 결과가 100건 넘게 잘린 이름은 "없음"이라 하지 않고 "확인 못 함"으로 둡니다.
- 공공데이터포털 개발계정은 자료마다 하루 호출 한도가 있습니다. 한도 초과(`LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR`)를 받으면 그 자료는 한국 시간 자정까지 다시 부르지 않고, 화면에 어느 자료가 언제 풀리는지 적습니다. 이름 검색 결과는 24시간 저장해서 같은 이름을 하루에 두 번 묻지 않습니다. 로컬 개발에서도 `DEV_CACHE_DIR`을 주면 이 결과를 파일로 남겨, 서버를 다시 켜도 한도를 쓰지 않습니다.
- 가게 하나를 처음 열 때 GenRank 호출은 보통 9번(8주 결과 + 지역 순위)이고, 결과를 못 받은 주가 있을 때만 기록(history) 1번이 더해져 최대 10번입니다. 지난 주 결과는 바뀌지 않아 30일 저장하므로 같은 질문의 다른 가게는 지역 순위 1번만 부르고, 같은 주에 다시 열면 0번입니다.
- IP당 분당 찾기 20회, 가게 화면 40회로 요청을 제한합니다. 질문 답에 없는 가게 id는 개요 한 번으로 먼저 확인하고, 없으면 더 부르지 않습니다.

## 보안과 개인정보

- API 키는 서버 환경변수(`GENRANK_API_KEY`, `DATAGOKR_KEY`)에만 있습니다. 브라우저, 화면, 로그, 저장소에 나가지 않습니다. CI에서 gitleaks로 키 패턴을 검사합니다.
- 이름, 연락처, 로그인을 받지 않습니다. 사장님이 남긴 글 주소는 저장하지 않고 화면 주소에만 붙으며, 그 화면은 캐시하지 않습니다(`private, no-store`).
- 다시 온 사람에게 비교 링크를 띄우려고, 지난번 본 측정 주(날짜 하나)만 그 브라우저 `localStorage`에 둡니다. 서버로 보내지 않습니다.
- CSP로 외부 스크립트를 막습니다.

## 데이터 출처

- AI 답 속 가게 이름, 순서, 링크, 지역 순위: GenRank.com API v2. 출처 GenRank.com.
- 가게 주소, 영업 상태, 인허가일: 행정안전부 지방행정 인허가 조회서비스(공공데이터포털).
- 할 일 문장은 이 앱의 해석이며 GenRank.com의 의견이 아닙니다.

## 만든 과정

만든 사람(최성지)은 광주에서 자랐고, 아빠가 전통시장 상인회장이라 동네 가게가 손님을 놓치는 걸 가까이서 봤습니다. 손님이 지도 앱 대신 AI에게 묻기 시작하면, 사장님은 어디서 손님을 놓치는지조차 모르게 됩니다. 그래서 숫자판이 아니라 사장님이 일요일에 한 번 열어 할 일 하나를 정하는 화면으로 만들었습니다.

- 2026-12-18~20: 기획, 화면 시안, 로컬 시제품. 실제 API 응답을 보고 "AI마다 답이 거의 안 겹친다"는 점에서 출발했습니다.
- 2026-12-21부터: 이 저장소에 커밋하며 개발, 배포.
- 기획과 검수: 최성지. 코드 작성: Claude Code(Anthropic Claude)와 함께.

<img src="docs/shop-mobile.jpg" width="300" alt="휴대폰(390px) 가게 화면"> <img src="docs/shop-mobile-ledger.jpg" width="300" alt="휴대폰에서 출석부를 옆으로 민 화면: AI 이름 칸 고정">

## 라이선스

코드 MIT. 글꼴 Wanted Sans는 SIL Open Font License 1.1(`public/fonts/OFL.txt`, 미리보기 그림용 TTF는 `assets/og/`).
