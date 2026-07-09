# TradingAgents 실행 러너 — Next.js API가 백그라운드로 호출한다.
# 사용법: python scripts/run_agents.py <6자리 종목코드> [.KS|.KQ]
# 결과: .cache/agents/<코드>.json  ({status: running|done|error, ...})
import json
import os
import shutil
import sys
import time
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TA_DIR = ROOT / "TradingAgents"
OUT_DIR = ROOT / ".cache" / "agents"

sys.path.insert(0, str(TA_DIR))

# 프로젝트 경로에 한글이 있어 curl이 venv 안의 CA 파일을 못 읽는다.
# 인증서를 ASCII 경로로 복사하고 certifi가 그 경로를 가리키게 한다.
import certifi  # noqa: E402

_CA = Path("C:/Users/Public/mst-cacert.pem")
if not _CA.exists():
    shutil.copy(certifi.where(), _CA)
certifi.where = lambda: str(_CA)
os.environ["CURL_CA_BUNDLE"] = str(_CA)
os.environ["SSL_CERT_FILE"] = str(_CA)

from dotenv import load_dotenv  # noqa: E402
from langchain_core.callbacks import BaseCallbackHandler  # noqa: E402

# tradingagents.default_config가 import 시점에 환경변수를 읽으므로 먼저 로드
load_dotenv(TA_DIR / ".env")


def write_json(path: Path, data: dict):
    """부분 파일을 읽지 않도록 임시 파일에 쓰고 교체한다."""
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


class ProgressHandler(BaseCallbackHandler):
    """LLM 호출 이벤트마다 상태 JSON에 진행 단계·호출 수·하트비트를 기록한다.

    UI가 이 파일을 폴링해 "지금 어떤 에이전트가 일하는 중인지 / 살아있는지"를
    보여준다. 쓰기는 2초에 1회로 제한(단계 전환은 즉시).
    """

    def __init__(self, out_path: Path, base: dict):
        self.out = out_path
        self.base = base
        self.stage = ""
        self.llm_calls = 0
        self._last_write = 0.0

    def _touch(self, force=False):
        now = time.time()
        if not force and now - self._last_write < 2:
            return
        self._last_write = now
        d = dict(self.base)
        d.update(
            stage=self.stage,
            llmCalls=self.llm_calls,
            updatedAt=datetime.now().isoformat(timespec="seconds"),
        )
        write_json(self.out, d)

    def on_chat_model_start(self, serialized, messages, **kwargs):
        node = (kwargs.get("metadata") or {}).get("langgraph_node")
        changed = bool(node) and node != self.stage
        if node:
            self.stage = node
        self.llm_calls += 1
        self._touch(force=changed)

    def on_llm_end(self, response, **kwargs):
        self._touch()

    def on_llm_error(self, error, **kwargs):
        self._touch(force=True)


def resolve_ticker(code: str) -> str:
    """6자리 코드 → 야후 파이낸스 티커. 접미사를 못 받았을 때의 폴백.

    야후가 잘못된 접미사에도 값을 주는 경우가 있어 신뢰도가 낮다.
    정상 경로에서는 API 라우트가 KIS 시장 구분으로 접미사를 넘겨준다.
    """
    import yfinance as yf

    for suffix in (".KS", ".KQ"):
        try:
            if yf.Ticker(code + suffix).fast_info.last_price:
                return code + suffix
        except Exception:
            continue
    raise RuntimeError(f"야후 파이낸스에서 {code}를 찾을 수 없습니다 (.KS/.KQ 모두 실패)")


def main():
    code = sys.argv[1]
    suffix = sys.argv[2] if len(sys.argv) > 2 else None
    out = OUT_DIR / f"{code}.json"
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 로그는 러너가 직접 기록한다 — Next.js가 파일 핸들을 넘겨주는 방식은
    # dev 서버 워커와 얽혀 불안정했음
    log = open(OUT_DIR / f"{code}.log", "w", encoding="utf-8", buffering=1)
    sys.stdout = sys.stderr = log
    started = datetime.now().isoformat(timespec="seconds")
    running = {"status": "running", "code": code, "startedAt": started, "pid": os.getpid()}
    write_json(out, running)
    progress = ProgressHandler(out, running)

    try:
        ticker = code + suffix if suffix else resolve_ticker(code)

        from tradingagents.default_config import DEFAULT_CONFIG
        from tradingagents.graph.trading_graph import TradingAgentsGraph

        config = DEFAULT_CONFIG.copy()
        # 종목 뉴스는 네이버 뉴스 벤더 사용 (아래에서 등록)
        config["tool_vendors"] = {"get_news": "naver"}
        ta = TradingAgentsGraph(config=config, callbacks=[progress])

        # 한국 소스 주입 — 미국 커뮤니티(StockTwits/Reddit)와 야후 영어 뉴스는
        # 한국 종목에서 비어 있으므로 네이버 소스로 교체한다.
        # sentiment_analyst는 from-import로 이름을 바인딩하므로 그 모듈 속성을 교체해야 함.
        import kr_sources
        import tradingagents.agents.analysts.sentiment_analyst as sa
        from tradingagents.dataflows import interface

        interface.VENDOR_METHODS["get_news"]["naver"] = kr_sources.naver_news
        sa.fetch_stocktwits_messages = lambda ticker, *a, **kw: kr_sources.fetch_board(ticker)
        sa.fetch_reddit_posts = lambda ticker, *a, **kw: kr_sources.fetch_cafe_blog(ticker)
        sa._build_system_message = kr_sources.build_sentiment_prompt

        # API 라우트가 만들어 둔 터미널 브리핑(기술적 분석·컨센서스·공시·뉴스)을
        # 종목 컨텍스트에 붙인다 — instrument_context는 모든 에이전트에게 전달된다
        briefing_file = OUT_DIR / f"{code}.briefing.md"
        if briefing_file.exists():
            briefing = briefing_file.read_text(encoding="utf-8")
            original_resolve = ta.resolve_instrument_context

            def resolve_with_briefing(t, asset_type="stock"):
                return original_resolve(t, asset_type) + "\n\n" + briefing

            ta.resolve_instrument_context = resolve_with_briefing

        state, decision = ta.propagate(ticker, date.today().isoformat())

        debate = state.get("investment_debate_state") or {}
        risk = state.get("risk_debate_state") or {}
        sections = [
            ("시장(기술) 분석", state.get("market_report")),
            ("심리 분석", state.get("sentiment_report")),
            ("뉴스 분석", state.get("news_report")),
            ("펀더멘털 분석", state.get("fundamentals_report")),
            ("강세론 (Bull)", debate.get("bull_history")),
            ("약세론 (Bear)", debate.get("bear_history")),
            ("리서치 매니저 결론", debate.get("judge_decision")),
            ("트레이더 계획", state.get("trader_investment_plan")),
            ("최종 결정 (포트폴리오 매니저)", risk.get("judge_decision")),
        ]
        write_json(out, {
            "status": "done",
            "code": code,
            "ticker": ticker,
            "date": date.today().isoformat(),
            "decision": decision,
            "reports": [{"title": t, "content": c} for t, c in sections if c],
            "startedAt": started,
            "finishedAt": datetime.now().isoformat(timespec="seconds"),
        })
    except Exception as e:
        write_json(out, {
            "status": "error",
            "code": code,
            "error": f"{type(e).__name__}: {e}",
            "startedAt": started,
            "finishedAt": datetime.now().isoformat(timespec="seconds"),
        })
        raise


if __name__ == "__main__":
    main()
