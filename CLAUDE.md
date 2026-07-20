# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 프로젝트 개요

한국 주식 개인투자자용 로컬 웹 터미널. 종목 하나를 검색하면 일봉 차트·재무·공시·뉴스·수급·커뮤니티 여론이 한 화면에 뜨고, TradingAgents 멀티에이전트 LLM 분석을 백그라운드로 돌릴 수 있다. 단일 사용자 로컬 실행 전제 — 인증/멀티테넌시 없음.

## 명령어

```bash
npm run dev        # 개발 서버 (http://localhost:3000)
npm run build      # 프로덕션 빌드
npx tsx scripts/backtest.ts   # 신호 룰 백테스트 (dev 서버 실행 중이어야 함)
```

- lint/test 스크립트는 없다. 타입 체크는 `npx tsc --noEmit`.
- `My Stock Terminal 시작.bat`: 사용자용 원클릭 실행 (dev 서버 + 브라우저 오픈).
- 에이전트 러너 단독 실행: `TradingAgents\.venv\Scripts\python.exe -X utf8 scripts/run_agents.py <6자리코드> [.KS|.KQ]` → 결과는 `.cache/agents/<코드>.json`, 로그는 `<코드>.log`.

## 아키텍처

**Next.js 15 App Router + React 19 + TypeScript.** UI는 사실상 `app/page.tsx` 단일 페이지(+`components/` 3개). `app/api/*/route.ts`는 얇은 핸들러이고 실제 로직은 전부 `lib/`에 있다.

### 데이터 소스 레이어 (`lib/`)

| 파일 | 소스 | 주의점 |
|---|---|---|
| `kis.ts` | 한국투자증권 OpenAPI (시세·일봉·수급·투자의견) | 아래 "KIS 제약" 참고 |
| `dart.ts` | OpenDART (공시·상장사 목록) | 상장사 목록은 `.cache/corps.json`에 1회 캐시 |
| `naver.ts` | 네이버 검색 API (뉴스) | |
| `consensus.ts` | 네이버 증권 모바일 JSON (FnGuide 컨센서스 중계) | **비공식 API — 형식이 바뀔 수 있음** |
| `research.ts` | 네이버 증권 리서치 (애널리스트 리포트) | 페이지가 **EUC-KR**이라 별도 디코딩 |
| `community.ts` | 네이버 종목토론실·카페 (개인투자자 심리) | `scripts/kr_sources.py`의 TS 포팅 |
| `indicators.ts` | 기술적 지표 계산 | 순수 함수, 서버/클라이언트 공용 |
| `briefing.ts` | 위 소스들을 에이전트용 마크다운 브리핑으로 집계 | |

**KIS 제약** (`lib/kis.ts`): 토큰 발급이 1분 1회 제한 → `.cache/kis-token.json`에 캐시. 키 변경 후 인증 오류가 나면 이 파일을 지울 것. 초당 호출 한도 때문에 모든 KIS 호출은 모듈 레벨 큐(`kisQueue`)로 직렬화되고 호출 간 300ms 간격을 둔다 — 새 KIS 함수를 추가할 때 반드시 `kisGet()`을 통할 것.

### 영속성

DB 없음. `.cache/`(gitignored)가 저장소 역할: KIS 토큰, 상장사 목록, 워치리스트(`watchlist.json`), 에이전트 실행 상태/결과(`agents/`).

### AI 에이전트 분석 파이프라인

1. `POST /api/agents/[code]` → KIS 시장 구분으로 야후 티커 접미사(.KS/.KQ) 확정 → `buildBriefing()`으로 `.cache/agents/<코드>.briefing.md` 생성 → Python 러너를 detached로 spawn 후 즉시 응답.
2. `scripts/run_agents.py`가 TradingAgents 그래프를 실행하며 진행 상태를 `.cache/agents/<코드>.json`에 기록 (LangChain 콜백으로 단계·LLM 호출 수·하트비트).
3. UI(`components/AgentPanel.tsx`)가 `GET /api/agents/[code]`를 폴링. GET 핸들러는 pid 생존 검사로 좀비 running 상태를 error로 전환한다.

**한국 소스 주입**: TradingAgents는 미국 소스(StockTwits/Reddit/야후 뉴스) 기반이라 한국 종목에서 비어 있다. `run_agents.py`가 런타임에 몽키패치로 `scripts/kr_sources.py`(네이버 종토방·카페·블로그·뉴스)로 교체한다. `kr_sources.py`의 계약: **프롬프트용 평문 str 반환, 실패 시 예외 대신 센티널 문자열 (절대 raise 금지)**.

**LLM 설정**: 프로바이더 키·모델 선택은 `TradingAgents/.env`에 있고 `/api/agents/settings`가 읽고 쓴다 (키 전체는 브라우저로 보내지 않고 끝 4자리만).

### TradingAgents/ 디렉토리

TauricResearch의 오픈소스 프레임워크를 벤더링한 것으로 **gitignored** — 여기를 직접 수정해도 추적되지 않는다. 동작을 바꿔야 하면 `run_agents.py`의 런타임 패치 방식을 따를 것. Python 의존성은 `TradingAgents/.venv`에 있다.

## 환경 / 플랫폼 주의

- API 키는 루트 `.env.local`: `KIS_APP_KEY/SECRET`, `DART_API_KEY`, `NAVER_CLIENT_ID/SECRET`. 모의투자 키면 `KIS_BASE_URL=https://openapivts.koreainvestment.com:29443` 추가.
- 프로젝트 경로에 한글이 있어 Python의 curl이 venv 안 CA 파일을 못 읽는다 → `run_agents.py`가 인증서를 `C:/Users/Public/mst-cacert.pem`으로 복사해 우회한다. 경로 관련 이슈를 만나면 이 패턴을 기억할 것.
- 코드 주석·UI 텍스트는 한국어가 관례다.
