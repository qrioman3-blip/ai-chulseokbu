# AI 출석부

동네 가게 사장님이, 손님이 AI에게 "광주 치과 추천해 줘"처럼 물을 때 우리 가게 이름을 어느 AI가 부르고 어느 AI가 안 부르는지 매주 확인하고, 안 불러 준 AI가 읽은 곳을 보고 이번 주 할 일을 정하는 휴대폰 웹앱입니다.

배포: https://ai-chulseokbu.vercel.app
저장소: https://github.com/qrioman3-blip/ai-chulseokbu
데이터: GenRank.com API v2 (지역 지수, 매주 일요일 측정), 행정안전부 인허가 조회서비스

손님이 AI에게 "광주 치과 추천해 줘"라고 물으면 네이버 AI 브리핑, 네이버 AI탭, 구글 AI 개요, ChatGPT, Gemini, Claude가 저마다 다른 가게를 댑니다. 2026년 12월 13일 측정에서 광주 치과는 AI 답에 이름이 나온 31곳 중 27곳이 AI 한 개에서만 나왔고, 세 개 이상이 같이 부른 곳은 없었습니다. 업종 순위표 한 줄로는 사장님이 무엇을 해야 할지 알 수 없습니다.

AI 출석부는 가게 하나를 AI별로 매주 따라갑니다.

1. 지역, 업종, 가게 이름을 넣으면 최근 8주 동안 AI마다 우리 가게 이름을 불렀는지 출석 도장으로 보여 줍니다. 도장 숫자는 그 주 그 AI 답 속 순서입니다.
2. AI가 우리 가게를 소개한 문장을 답 원문에서 그대로 보여 줍니다. 틀린 영업시간이나 진료 과목이 있으면 바로 보입니다.
3. 안 불러 준 AI마다, 최근 4주 동안 그 AI가 같은 질문에 링크를 단 곳을 종류별로 세고(네이버 플레이스, 블로그, 비교 사이트, 공공기관 등) 거기서 확인할 일을 적어 줍니다.
4. 사장님이 글이나 홈페이지 주소를 남기면, 그 주소가 AI 답 링크에 나온 주에 링크 도장을 찍습니다. 주소는 저장하지 않고 화면 주소에만 붙습니다.
5. 행정안전부 인허가 자료로 가게 주소와 영업 상태를 확인하고, 같은 이름 가게가 여러 곳이면 고르게 하고, 같은 이름의 폐업 기록이 있으면 알려 줍니다.
6. 이름이 한 번도 안 나온 가게는, 그 동네 같은 업종에서 AI들이 링크를 단 곳 체크리스트로 이번 주 할 일을 정리합니다.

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

## 화면과 API

| 화면 | 값 | GenRank API v2 | 칸 |
|---|---|---|---|
| 첫 화면 | 이름 나온 가게 수, AI 한 개에서만 나온 수 | `/questions/{slug}/results` | `responses[].entities[]` |
| 출석부 | 주별 도장 (8주) | `/questions/{slug}/history?entity=` | `points[].rank` |
| 출석부 | 지난주 비교, 링크 도장, 소개 문장 | `/questions/{slug}/results?week=` (4주) | `entities[].rank`, `citations[]`, `response_text` |
| 출석부 | GenRank 지역 순위 | `/entities/{id}/overview` | `regions[].rank` |
| 처방 | AI별 링크 종류와 수 | `/questions/{slug}/results?week=` (4주) | `citations[].domain`, `type` |
| 0번 가게 | 4주간 이름 나온 가게 수 | `/categories/{key}/questions?region_id=` | `gate.entities` |
| 가게 찾기 | 이름 검색 | `/entities/search` | `entities[]` |

`{slug}`는 `{업종 키}--{지역 슬러그}`입니다. 지역 패널 AI 6개만 씁니다(측정이 끝난 옛 AI는 뺌).

## 구조

- TypeScript, 프레임워크 없음. Vercel 서버 함수 하나(`api/app.ts`)가 HTML을 서버에서 그립니다. 자바스크립트가 꺼져 있어도 모든 숫자와 표가 보이고, `public/app.js`는 자동 완성, 업종 목록 바꾸기, 체크리스트 요약만 합니다.
- `src/genrank.ts` GenRank 클라이언트: 재시도(429면 Retry-After 만큼 한 번), ETag, 실패하면 이전 응답을 "오래된 자료"로 표시하고 보여 줌.
- `src/ledger.ts` 출석부 계산, `src/sources.ts` 링크 종류 규칙, `src/names.ts` 가게 이름 맞추기, `src/license.ts` 인허가 조회.
- 휴대폰 먼저, 980px 이상에서는 2단.

## 캐시와 호출 한도

GenRank는 매주 일요일 새벽에 측정합니다. 그래서

- 최신 주 응답은 다음 일요일 06:00(KST)까지 캐시합니다. 지난 주 응답은 바뀌지 않으니 30일 둡니다.
- 캐시는 메모리, Vercel Runtime Cache, CDN(`Cache-Control: s-maxage`) 세 겹입니다.
- 가게 하나를 처음 열 때 GenRank 호출은 최대 6번(4주 결과 + 8주 기록 + 지역 순위)이고, 같은 주에 다시 열면 0번입니다. 같은 질문의 다른 가게는 4주 결과를 같이 씁니다.
- IP당 분당 20회로 요청을 제한합니다.

## 보안과 개인정보

- API 키는 서버 환경변수(`GENRANK_API_KEY`, `DATAGOKR_KEY`)에만 있습니다. 브라우저, 화면, 로그, 저장소에 나가지 않습니다. CI에서 gitleaks로 키 패턴을 검사합니다.
- 이름, 연락처, 로그인을 받지 않습니다. 사장님이 남긴 글 주소는 저장하지 않고 화면 주소에만 붙으며, 그 화면은 캐시하지 않습니다(`private, no-store`).
- CSP로 외부 스크립트를 막습니다.

## 실행

```
npm install
cp .env.example .env   # 키 두 개
npm test               # 키 없이 fixtures/로 37개 테스트
npm run typecheck
GENRANK_API_KEY=... DATAGOKR_KEY=... npm run dev   # http://localhost:5173
```

테스트는 2026-12-13 주 실제 응답 일부(`fixtures/`, 답 원문은 해당 가게 근처 줄만 남김)로 화면 숫자를 기대값과 맞춰 봅니다.

## 데이터 출처

- AI 답 속 가게 이름, 순서, 링크, 지역 순위: GenRank.com API v2. 출처 GenRank.com.
- 가게 주소, 영업 상태, 인허가일: 행정안전부 지방행정 인허가 조회서비스(공공데이터포털).
- 할 일 문장은 이 앱의 해석이며 GenRank.com의 의견이 아닙니다.

## 만든 과정

- 2026-12-18~20: 기획, 화면 시안, 로컬 시제품. 실제 API 응답을 보고 "AI마다 답이 거의 안 겹친다"는 점에서 출발했습니다.
- 2026-12-21부터: 이 저장소에 커밋하며 개발, 배포.
- 기획과 검수: 최성지. 코드 작성: Claude Code(Anthropic Claude)와 함께.

## 라이선스

코드 MIT. 글꼴 Wanted Sans는 SIL Open Font License 1.1(`public/fonts/OFL.txt`).
