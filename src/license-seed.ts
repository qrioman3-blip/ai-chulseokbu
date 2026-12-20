// 예시 가게 세 곳의 인허가 확인 결과 (2026-12-18 16:35 KST에 공공데이터포털에서 받은 응답으로 계산).
// 공공데이터포털이 응답하지 않고 저장해 둔 결과도 없을 때만 쓰고, 화면에 확인한 날짜를 같이 보여 준다.
// 다시 만들기: fixtures/license.*.json 응답으로 lookupLicense를 돌린 결과.
import type { LicenseLookup } from "./license.js";

export const LICENSE_SEED: Record<string, LicenseLookup> = {
  "a22c10b4-f137-4d56-bd83-051a5ff4d910": {
    "state": "ok",
    "best": {
      "name": "완플란트치과의원",
      "status": "영업/정상",
      "detailStatus": "영업중",
      "open": true,
      "roadAddress": "전남광주통합특별시 서구 상무중앙로34번길 2, 2,3,4층 (치평동)",
      "lotAddress": "전남광주통합특별시 서구 치평동 1252-3",
      "licensedOn": "2024-08-15",
      "closedOn": "",
      "kind": "치과의원",
      "service": "의원"
    },
    "others": [],
    "closedSameName": [],
    "receipt": [
      "https://apis.data.go.kr/1741000/clinics/info?cond[BPLC_NM::LIKE]=완플란트",
      "https://apis.data.go.kr/1741000/hospitals/info?cond[BPLC_NM::LIKE]=완플란트",
      "https://apis.data.go.kr/1741000/hospitals/info?cond[BPLC_NM::LIKE]=플란트",
      "https://apis.data.go.kr/1741000/hospitals/info?cond[BPLC_NM::LIKE]=완플란"
    ],
    "checkedAt": "2026-12-18T07:35:00.000Z"
  },
  "702088f8-6379-47ac-bb0d-e2d46e966355": {
    "state": "ok",
    "best": {
      "name": "르 에보(LE EVO) 서면점",
      "status": "영업/정상",
      "detailStatus": "영업",
      "open": true,
      "roadAddress": "부산광역시 부산진구 전포대로 196, 1층 (전포동)",
      "lotAddress": "부산광역시 부산진구 전포동 345-18",
      "licensedOn": "2014-11-17",
      "closedOn": "",
      "kind": "일반미용업",
      "service": "미용업"
    },
    "others": [],
    "closedSameName": [],
    "receipt": [
      "https://apis.data.go.kr/1741000/beauty_salons/info?cond[BPLC_NM::LIKE]=르에보",
      "https://apis.data.go.kr/1741000/beauty_salons/info?cond[BPLC_NM::LIKE]=에보"
    ],
    "checkedAt": "2026-12-18T07:35:00.000Z"
  },
  "61ed3cd1-d4c7-4821-8281-92fa4c539c6c": {
    "state": "ok",
    "best": {
      "name": "윈드스톤",
      "status": "영업/정상",
      "detailStatus": "영업",
      "open": true,
      "roadAddress": "제주특별자치도 제주시 애월읍 광성로 272, 1층",
      "lotAddress": "제주특별자치도 제주시 애월읍 광령리 1227-2",
      "licensedOn": "2016-05-26",
      "closedOn": "",
      "kind": "기타",
      "service": "일반음식점"
    },
    "others": [],
    "closedSameName": [],
    "receipt": [
      "https://apis.data.go.kr/1741000/rest_cafes/info?cond[BPLC_NM::LIKE]=윈드스톤",
      "https://apis.data.go.kr/1741000/general_restaurants/info?cond[BPLC_NM::LIKE]=윈드스톤",
      "https://apis.data.go.kr/1741000/rest_cafes/info?cond[BPLC_NM::LIKE]=드스톤",
      "https://apis.data.go.kr/1741000/rest_cafes/info?cond[BPLC_NM::LIKE]=윈드스"
    ],
    "checkedAt": "2026-12-18T07:35:00.000Z"
  }
};
