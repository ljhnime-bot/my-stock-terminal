# My Stock Terminal — 개인 투자자 터미널

한국 주식 종목 하나를 검색하면 **일봉 차트 · 재무 요약 · 최근 공시 · 뉴스**가 한 화면에 뜨는 로컬 웹 대시보드.

## 데이터 소스

| 데이터 | 소스 |
|---|---|
| 시세·일봉 차트 | 한국투자증권 OpenAPI |
| 재무제표·공시 | OpenDART |
| 뉴스 | 네이버 검색 API |
| 종목 검색 | OpenDART 상장사 목록 (최초 1회 다운로드 후 `.cache/`에 저장) |

## 실행 방법

1. `.env.local` 파일을 열어 발급받은 키 5개를 붙여넣는다.
2. 의존성 설치 후 개발 서버 실행:

```bash
npm install
npm run dev
```

3. 브라우저에서 http://localhost:3000 접속 → 종목명 검색.

## 주의

- KIS 토큰은 1분당 1회만 발급되므로 `.cache/kis-token.json`에 캐시해서 재사용한다. 키를 바꿨는데 인증 오류가 나면 이 파일을 지우고 재시도.
- 재무 요약은 사업보고서(연간) 기준 최근 3개 연도, 연결재무제표 우선.
- 시세는 KIS 실전투자 도메인 기준. 모의투자 키라면 `.env.local`에 `KIS_BASE_URL=https://openapivts.koreainvestment.com:29443` 추가.
