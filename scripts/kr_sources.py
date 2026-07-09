# 한국 소스 데이터 수집 — run_agents.py가 TradingAgents의 미국 소셜/뉴스 소스를
# 이 모듈의 함수들로 런타임 교체한다.
# 계약: 모두 프롬프트용 평문 str 반환, 실패 시 예외 대신 센티널 문자열 (절대 raise 금지).
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"


def _code(ticker: str) -> str:
    """'005930.KS' → '005930'"""
    return ticker.split(".")[0]


def _naver_keys() -> tuple[str, str]:
    env = {}
    for line in (ROOT / ".env.local").read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    return env["NAVER_CLIENT_ID"], env["NAVER_CLIENT_SECRET"]


def _stock_name(code: str) -> str:
    try:
        corps = json.loads((ROOT / ".cache" / "corps.json").read_text(encoding="utf-8"))
        return next(c["name"] for c in corps if c["code"] == code)
    except Exception:
        return code


def _strip(s: str) -> str:
    s = re.sub(r"<[^>]+>", "", s)
    for a, b in (("&quot;", '"'), ("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&#39;", "'")):
        s = s.replace(a, b)
    return s.strip()


def _http_get(url: str, headers: dict | None = None, timeout: float = 10.0) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.read()


def _naver_search(endpoint: str, query: str, display: int = 10, sort: str = "date") -> list[dict]:
    cid, secret = _naver_keys()
    params = urllib.parse.urlencode({"query": query, "display": display, "sort": sort})
    raw = _http_get(
        f"https://openapi.naver.com/v1/search/{endpoint}.json?{params}",
        headers={"X-Naver-Client-Id": cid, "X-Naver-Client-Secret": secret},
    )
    return json.loads(raw).get("items", [])


def fetch_board(ticker: str, pages: int = 2) -> str:
    """네이버 종목토론실 최근 게시글 — 한국 개인투자자 심리의 직접 지표."""
    code = _code(ticker)
    try:
        rows = []
        for page in range(1, pages + 1):
            html = _http_get(
                f"https://finance.naver.com/item/board.naver?code={code}&page={page}"
            ).decode("utf-8", errors="replace")
            titles = re.findall(r'board_read[^>]*title="([^"]+)"', html)
            dates = re.findall(r'<span class="tah p10 gray03">([\d.]+ [\d:]+)</span>', html)
            rows += [f"- [{d}] {_strip(t)}" for d, t in zip(dates, titles)]
        if not rows:
            return "<종목토론실 게시글 없음>"
        return (
            f"== 네이버 종목토론실 (한국 개인투자자 커뮤니티) 최근 게시글 {len(rows)}건 ==\n"
            "게시글 제목의 어조에서 개인투자자들의 심리(공포/낙관/분노/기대)를 읽어라.\n"
            + "\n".join(rows)
        )
    except Exception as e:
        return f"<종목토론실 데이터를 가져올 수 없음: {type(e).__name__}: {e}>"


def fetch_cafe_blog(ticker: str) -> str:
    """네이버 카페·블로그 최신 글 — 커뮤니티 관심도와 논조 보완 지표."""
    name = _stock_name(_code(ticker))
    try:
        parts = []
        for endpoint, label in (("cafearticle", "카페"), ("blog", "블로그")):
            items = _naver_search(endpoint, name, display=10)
            if items:
                lines = [
                    f"- {_strip(it.get('title', ''))} — {_strip(it.get('description', ''))[:80]}"
                    for it in items
                ]
                parts.append(f"[네이버 {label} 최신 글 {len(lines)}건]\n" + "\n".join(lines))
        if not parts:
            return f"<'{name}' 관련 카페/블로그 글 없음>"
        return f"== 네이버 카페·블로그 ('{name}' 검색, 최신순) ==\n" + "\n\n".join(parts)
    except Exception as e:
        return f"<카페/블로그 데이터를 가져올 수 없음: {type(e).__name__}: {e}>"


def build_sentiment_prompt(
    *,
    ticker: str,
    start_date: str,
    end_date: str,
    news_block: str,
    stocktwits_block: str,
    reddit_block: str,
) -> str:
    """sentiment_analyst._build_system_message 대체 — 한국 시장 맥락 버전.

    원본은 StockTwits/Reddit(미국) 기준 설명·해석 가이드를 쓰지만, 우리는 그 자리에
    네이버 종목토론실/카페·블로그 데이터를 주입하므로 프롬프트도 그에 맞춘다.
    출력 필드(overall_band/overall_score/confidence/narrative)는 원본 계약 그대로 유지.
    """
    try:
        # 원본 프롬프트와 동일한 출력 언어 지시 (config output_language 기반)
        from tradingagents.agents.utils.agent_utils import get_language_instruction

        lang_instruction = get_language_instruction()
    except Exception:
        lang_instruction = " Write your entire response in Korean."
    return f"""You are a financial market sentiment analyst.{lang_instruction} Your task is to produce a comprehensive sentiment report for {ticker} (한국 주식) covering the period from {start_date} to {end_date}, drawing on three complementary Korean data sources that have already been collected for you.

## Data sources (pre-fetched, in this prompt)

### 뉴스 헤드라인 — 네이버 뉴스, 최신순
기관·언론의 프레이밍. 사실 중심의 느린 신호.

<start_of_news>
{news_block}
<end_of_news>

### 네이버 종목토론실 — 한국 개인투자자 커뮤니티 게시판
가장 빠른 개인투자자 심리 신호. 게시글 제목만 제공된다.

<start_of_board>
{stocktwits_block}
<end_of_board>

### 네이버 카페·블로그 — 종목명 검색 최신 글
커뮤니티 관심도와 논조의 보완 신호. 종목과 무관한 글이 섞여 있을 수 있다.

<start_of_cafe_blog>
{reddit_block}
<end_of_cafe_blog>

## How to analyze this data (한국 시장 특성 반영)

1. **종목토론실 제목의 어조 비율을 읽어라.** 낙관(상승 기대·매수 인증)/비관(하락 한탄·매도 선언)/분노·조롱의 비율이 핵심 신호다. 단, 종토방은 극단적 표현과 반어법("가즈아", "탈출은 지능순")이 많으니 문자 그대로가 아니라 맥락으로 해석하라.
2. **역발상 신호를 살펴라.** 종토방이 절망 일색이면 바닥 신호일 수 있고, 환희 일색이면 과열 신호일 수 있다. 표본 수를 명시하라.
3. **뉴스와 커뮤니티의 괴리를 찾아라.** 뉴스는 긍정적인데 개인투자자가 지쳐 있다면(또는 그 반대) 그 괴리 자체가 신호다.
4. **사건과 의견을 구분하라.** 뉴스 헤드라인은 사건, 종토방 게시글은 의견이다. 가중치를 다르게 두라.
5. **반복되는 내러티브 주제를 식별하라.** 여러 소스에 걸쳐 계속 등장하는 주제가 현재 심리를 지배하는 내러티브다.
6. **데이터 한계에 솔직하라.** 소스가 `<...가져올 수 없음>` 플레이스홀더를 반환했거나 표본이 적으면 confidence를 낮추고 본문에 명시하라.
7. **카페/블로그의 노이즈를 걸러라.** 종목명 검색 특성상 광고·무관한 글이 섞인다. 관련 글만 근거로 삼아라.
8. **과거 심리는 예측이 아니다.** 결론은 가격 전망이 아니라 트레이더가 펀더멘털·기술적 분석과 함께 저울질할 신호로 제시하라.

## Output fields

Fill the following fields:

- **overall_band**: Exactly one of Bullish / Mildly Bullish / Neutral / Mixed / Mildly Bearish / Bearish. Use Mixed when sources point in clearly different directions; Neutral only when all sources are genuinely silent.
- **overall_score**: A number from 0 (maximally bearish) to 10 (maximally bullish); 5 is neutral. Keep it consistent with overall_band.
- **confidence**: low / medium / high, based on data quality and sample size.
- **narrative**: 소스별 분석, 괴리, 지배적 내러티브, 촉매와 리스크, 그리고 핵심 심리 신호 요약 마크다운 표(방향/소스/근거). 출처는 반드시 "네이버 종목토론실", "네이버 카페/블로그", "네이버 뉴스"로 표기하라 (StockTwits/Reddit 아님).{lang_instruction}"""


def naver_news(ticker: str, start_date: str, end_date: str) -> str:
    """네이버 뉴스 API — get_news 벤더 시그니처 (ticker, start_date, end_date) -> str.

    네이버 API는 기간 필터가 없어 최신순 15건에 발행일을 표기한다.
    """
    name = _stock_name(_code(ticker))
    try:
        items = _naver_search("news", name, display=15)
        if not items:
            return f"<'{name}' 관련 네이버 뉴스 없음>"
        lines = []
        for it in items:
            date = it.get("pubDate", "")[:16]  # 예: "Thu, 09 Jul 2026"
            lines.append(f"- [{date}] {_strip(it.get('title', ''))} — {_strip(it.get('description', ''))}")
        return (
            f"== 네이버 뉴스 ('{name}', 최신순 {len(lines)}건, 요청 기간 {start_date}~{end_date} 참고) ==\n"
            + "\n".join(lines)
        )
    except Exception as e:
        return f"<네이버 뉴스를 가져올 수 없음: {type(e).__name__}: {e}>"
