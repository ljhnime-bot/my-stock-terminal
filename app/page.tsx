"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { Candle, Quote, PriceDetail, InvestorDaily, CreditDaily, ShortDaily, InvestOpinion } from "@/lib/kis";
import type { ResearchReport } from "@/lib/research";
import type { Corp, Disclosure } from "@/lib/dart";
import type { NewsItem } from "@/lib/naver";
import type { Consensus, FinTable } from "@/lib/consensus";
import type { BoardPost, CommunityPost } from "@/lib/community";
import { analyze, evaluatePosition } from "@/lib/indicators";
import type { Position } from "@/lib/positions";

const Chart = dynamic(() => import("@/components/Chart"), { ssr: false });
const AgentPanel = dynamic(() => import("@/components/AgentPanel"), { ssr: false });
const WhyPanel = dynamic(() => import("@/components/WhyPanel"), { ssr: false });
const MarketDashboard = dynamic(() => import("@/components/MarketDashboard"), { ssr: false });

type Fetched<T> = { loading: boolean; data?: T; error?: string };

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

function useApi<T>(url: string | null): Fetched<T> {
  const [state, setState] = useState<Fetched<T>>({ loading: false });
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setState({ loading: true });
    fetchJson<T>(url)
      .then((data) => alive && setState({ loading: false, data }))
      .catch((e) => alive && setState({ loading: false, error: e.message }));
    return () => {
      alive = false;
    };
  }, [url]);
  return state;
}

function Panel<T>({ title, state, note, render }: {
  title: string;
  state: Fetched<T>;
  note?: string;
  render: (data: T) => React.ReactNode;
}) {
  return (
    <section className="panel">
      <h3>
        {title}
        {note && <em>{note}</em>}
      </h3>
      {state.loading && <div className="dim">불러오는 중…</div>}
      {state.error && <div className="error">{state.error}</div>}
      {state.data !== undefined && render(state.data)}
    </section>
  );
}

function FinTableView({ table }: { table: FinTable }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>계정</th>
            {table.periods.map((p, i) => (
              <th key={i} className="num">
                {p.title.replace(/\.$/, "")}
                {p.isEstimate && <b className="est-tag">E</b>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.title}>
              <td>{r.title}</td>
              {r.values.map((v, i) => (
                <td key={i} className={`num${table.periods[i].isEstimate ? " est" : ""}`}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const fmtCap = (억: number) =>
  억 >= 10000 ? `${(억 / 10000).toFixed(1)}조` : `${억.toLocaleString()}억`;

type Flows = {
  investors: InvestorDaily[] | null;
  credit: CreditDaily[] | null;
  shortSale: ShortDaily[] | null;
};

type Community = {
  board: BoardPost[] | null;
  cafe: CommunityPost[] | null;
  blog: CommunityPost[] | null;
};

type Research = {
  opinions: InvestOpinion[] | null;
  reports: ResearchReport[] | null;
};

const opnnCls = (o: string) =>
  /매수|buy|비중확대|overweight|outperform/i.test(o)
    ? "up"
    : /매도|sell|비중축소|underweight|underperform/i.test(o)
      ? "down"
      : "";

const fmtMd = (d: string) => `${d.slice(4, 6)}-${d.slice(6)}`;
const signCls = (v: number) => (v > 0 ? "up" : v < 0 ? "down" : "");
const fmtSigned = (v: number) => (v > 0 ? "+" : "") + v.toLocaleString();

// 보유 포지션 입력 폼 — 진입가·수량·진입일
function PositionForm({ initial, onSave, onCancel }: {
  initial?: Position | null;
  onSave: (p: { entryPrice: number; quantity: number; entryDate: string }) => void;
  onCancel: () => void;
}) {
  const [price, setPrice] = useState(initial ? String(initial.entryPrice) : "");
  const [qty, setQty] = useState(initial ? String(initial.quantity) : "");
  const [date, setDate] = useState(initial?.entryDate ?? new Date().toISOString().slice(0, 10));
  const valid = Number(price) > 0 && Number(qty) > 0;
  return (
    <div className="pos-form">
      <input type="number" placeholder="진입가 (원)" value={price} onChange={(e) => setPrice(e.target.value)} />
      <input type="number" placeholder="수량 (주)" value={qty} onChange={(e) => setQty(e.target.value)} />
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <button disabled={!valid} onClick={() => onSave({ entryPrice: Number(price), quantity: Number(qty), entryDate: date })}>
        저장
      </button>
      <button onClick={onCancel}>취소</button>
    </div>
  );
}

export default function Home() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Corp[]>([]);
  const [sel, setSel] = useState<Corp | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [watchlist, setWatchlist] = useState<Corp[]>([]);
  const [wlQuotes, setWlQuotes] = useState<Record<string, { price: number; change: number; changePct: number }>>({});
  const [positions, setPositions] = useState<Position[]>([]);
  const [posFormOpen, setPosFormOpen] = useState(false);

  const refreshWlQuotes = () => {
    fetchJson<typeof wlQuotes>("/api/watchlist/quotes").then(setWlQuotes).catch(() => {});
  };

  useEffect(() => {
    fetchJson<{ items: Corp[] }>("/api/watchlist")
      .then((d) => {
        setWatchlist(d.items);
        if (d.items.length > 0) refreshWlQuotes();
      })
      .catch(() => {});
    fetchJson<{ items: Position[] }>("/api/positions")
      .then((d) => setPositions(d.items))
      .catch(() => {});
  }, []);

  const inWatchlist = sel ? watchlist.some((i) => i.code === sel.code) : false;
  const toggleWatch = () => {
    if (!sel) return;
    fetch("/api/watchlist", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: inWatchlist ? "remove" : "add", item: sel }),
    })
      .then((r) => r.json())
      .then((d) => {
        setWatchlist(d.items);
        if (!inWatchlist) refreshWlQuotes();
      })
      .catch(() => {});
  };

  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    if (t === "dark" || t === "light") setTheme(t);
  }, []);

  const toggleTheme = () => {
    const t = theme === "light" ? "dark" : "light";
    setTheme(t);
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem("theme", t);
    } catch {}
  };

  useEffect(() => {
    if (!q.trim()) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      fetchJson<Corp[]>(`/api/search?q=${encodeURIComponent(q.trim())}`)
        .then(setResults)
        .catch(() => setResults([]));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const chart = useApi<{ quote: Quote; candles: Candle[]; detail: PriceDetail }>(
    sel ? `/api/candles/${sel.code}` : null
  );
  const cons = useApi<Consensus>(sel ? `/api/consensus/${sel.code}` : null);
  const disc = useApi<Disclosure[]>(sel ? `/api/disclosures/${sel.corp}` : null);
  const news = useApi<NewsItem[]>(sel ? `/api/news?q=${encodeURIComponent(sel.name)}` : null);
  const flows = useApi<Flows>(sel ? `/api/flows/${sel.code}` : null);
  const research = useApi<Research>(sel ? `/api/research/${sel.code}` : null);
  const community = useApi<Community>(
    sel ? `/api/community/${sel.code}?name=${encodeURIComponent(sel.name)}` : null
  );

  const quote = chart.data?.quote;
  const detail = chart.data?.detail;
  const forward = cons.data?.forward;
  const upDown = quote ? (quote.change > 0 ? "up" : quote.change < 0 ? "down" : "") : "";

  const report = useMemo(
    () => (chart.data && chart.data.candles.length > 60 ? analyze(chart.data.candles) : null),
    [chart.data]
  );

  // 보유 포지션 — 선택 종목에 입력된 포지션이 있으면 보유자 모드로 평가
  const myPos = sel ? (positions.find((p) => p.code === sel.code) ?? null) : null;
  useEffect(() => setPosFormOpen(false), [sel]);
  const posEval = useMemo(
    () => (report && quote && myPos ? evaluatePosition(report, quote.price, myPos) : null),
    [report, quote, myPos]
  );

  const postPosition = (body: { action: "set" | "remove"; item: Position }) => {
    fetch("/api/positions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.items) setPositions(d.items);
        setPosFormOpen(false);
      })
      .catch(() => {});
  };
  const savePosition = (p: { entryPrice: number; quantity: number; entryDate: string }) => {
    if (!sel) return;
    postPosition({ action: "set", item: { code: sel.code, name: sel.name, ...p } });
  };
  const removePosition = () => {
    if (!myPos) return;
    postPosition({ action: "remove", item: myPos });
  };

  // 대시보드 랭킹에서 종목 클릭 시 — 코드로 검색해 Corp(공시용 corp id 포함)를 해석
  const loadByCode = (code: string) => {
    fetchJson<Corp[]>(`/api/search?q=${encodeURIComponent(code)}`)
      .then((r) => r.length > 0 && setSel(r[0]))
      .catch(() => {});
  };

  return (
    <>
      <header className="topbar">
        <h1>My Stock Terminal</h1>
        <div className="searchbox">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="종목명 또는 코드 입력  (예: 삼성전자, 005930)"
          />
          {results.length > 0 && (
            <div className="search-results">
              {results.map((c) => (
                <button
                  key={c.corp}
                  onClick={() => {
                    setSel(c);
                    setQ("");
                    setResults([]);
                  }}
                >
                  <span>{c.name}</span>
                  <span className="dim num">{c.code}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="market-btn" onClick={() => setSel(null)} title="시장 대시보드로 이동">
          시장
        </button>
        <button className="theme-toggle" onClick={toggleTheme} title="라이트/다크 전환">
          {theme === "dark" ? "☀" : "🌙"}
        </button>
      </header>

      {watchlist.length > 0 && (
        <div className="watchlist-strip">
          {watchlist.map((item) => {
            const wq = wlQuotes[item.code];
            return (
              <button key={item.code} className="wl-chip" onClick={() => setSel(item)}>
                <b>{item.name}</b>
                {wq && (
                  <span className={`num ${signCls(wq.change)}`}>
                    {wq.price.toLocaleString()} ({wq.changePct > 0 ? "+" : ""}{wq.changePct.toFixed(2)}%)
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <main className="main">
        {!sel && (
          <>
            <p className="dim market-hint">종목을 검색하면 시세 · 차트 분석 · 실적 전망 · 공시 · 뉴스가 한 화면에 표시됩니다</p>
            <MarketDashboard onSelect={loadByCode} />
          </>
        )}

        {sel && (
          <>
            <div className="quote-head">
              <h2>{sel.name}</h2>
              <span className="dim num">{sel.code}</span>
              <button
                className={`star-btn ${inWatchlist ? "active" : ""}`}
                onClick={toggleWatch}
                title={inWatchlist ? "관심종목 해제" : "관심종목 추가"}
              >
                {inWatchlist ? "★" : "☆"}
              </button>
              {myPos && (
                <span className="pos-badge num">보유 {myPos.quantity.toLocaleString()}주</span>
              )}
              {quote && (
                <>
                  <span className={`price num ${upDown}`}>{quote.price.toLocaleString()}</span>
                  <span className={`num ${upDown}`}>
                    {quote.change > 0 ? "▲" : quote.change < 0 ? "▼" : ""}
                    {Math.abs(quote.change).toLocaleString()} ({quote.changePct.toFixed(2)}%)
                  </span>
                </>
              )}
            </div>

            {(detail || forward) && (
              <div className="stats-strip num">
                {detail && (
                  <>
                    <div><label>시가총액</label><span>{fmtCap(detail.marketCap)}</span></div>
                    <div><label>PER</label><span>{detail.per.toFixed(2)}</span></div>
                    <div><label>PBR</label><span>{detail.pbr.toFixed(2)}</span></div>
                    <div><label>EPS</label><span>{detail.eps.toLocaleString()}</span></div>
                    <div><label>BPS</label><span>{detail.bps.toLocaleString()}</span></div>
                    <div><label>52주 최고</label><span>{detail.w52High.toLocaleString()}</span></div>
                    <div><label>52주 최저</label><span>{detail.w52Low.toLocaleString()}</span></div>
                    <div><label>외인소진율</label><span>{detail.foreignRate.toFixed(1)}%</span></div>
                  </>
                )}
                {forward && (
                  <>
                    <div className="est"><label>{forward.label} EPS(E)</label><span>{forward.eps}</span></div>
                    <div className="est"><label>{forward.label} PER(E)</label><span>{forward.per}</span></div>
                  </>
                )}
              </div>
            )}

            <WhyPanel code={sel.code} name={sel.name} />

            <div className="chart-row">
              <Panel
                title="차트 분석"
                note="일봉 2년 · MA 5/20/60/120 · 볼린저(20,2σ) · RSI(14) · MACD(12,26,9) · 지지/저항"
                state={chart}
                render={(d) => (
                  <Chart
                    candles={d.candles}
                    levels={report?.levels}
                    plan={
                      report
                        ? {
                            entries: report.buyPlan.entries,
                            stop: posEval ? posEval.stopFinal : report.buyPlan.stop,
                          }
                        : undefined
                    }
                    position={myPos ? { entryPrice: myPos.entryPrice } : undefined}
                    theme={theme}
                  />
                )}
              />

              <section className="panel">
                <h3>기술적 분석<em>룰 기반 참고 지표 — 투자 판단의 책임은 본인에게 있습니다</em></h3>
                {report ? (
                  <>
                    {myPos && posEval && quote ? (
                      /* 보유자 모드 — 내 진입가 기준 평가 */
                      <div className="plan-card">
                        <div className="pos-summary">
                          <span>
                            내 포지션 — 진입 {myPos.entryPrice.toLocaleString()}원 ×{" "}
                            {myPos.quantity.toLocaleString()}주 ({myPos.entryDate})
                          </span>
                          <button className="pos-btn" onClick={() => setPosFormOpen((v) => !v)}>수정</button>
                          <button className="pos-btn" onClick={removePosition}>삭제</button>
                        </div>
                        {posFormOpen && (
                          <PositionForm initial={myPos} onSave={savePosition} onCancel={() => setPosFormOpen(false)} />
                        )}
                        <div className={`pos-pnl num ${signCls(posEval.pnlAmount)}`}>
                          {posEval.pnlPct > 0 ? "+" : ""}
                          {posEval.pnlPct.toFixed(1)}% ({fmtSigned(posEval.pnlAmount)}원)
                        </div>
                        <table className="plan-table">
                          <tbody>
                            <tr>
                              <td className="down">권고 손절선</td>
                              <td className="num down">
                                {posEval.stopFinal.toLocaleString()}원
                                <span className="dim">
                                  {" "}(진입가 대비 {(((posEval.stopFinal - myPos.entryPrice) / myPos.entryPrice) * 100).toFixed(1)}% ·
                                  현재가 대비 {(((posEval.stopFinal - quote.price) / quote.price) * 100).toFixed(1)}%)
                                </span>
                              </td>
                            </tr>
                            <tr>
                              <td>산출 근거</td>
                              <td className="dim">
                                {posEval.stopTechnical !== null && posEval.stopTechnical > posEval.stopFixed
                                  ? `기술적 손절(${posEval.stopTechnical.toLocaleString()}원)이 고정 -8%(${posEval.stopFixed.toLocaleString()}원)보다 높아 채택`
                                  : `진입가 -8% 고정 손절 채택${posEval.stopTechnical !== null ? ` (기술적 손절 ${posEval.stopTechnical.toLocaleString()}원보다 높음)` : ""}`}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                        <div className="plan-stance">{posEval.action}</div>
                        <p className="strategy">{posEval.rationale}</p>
                        {posEval.action === "추가 매수 검토(물타기)" && report.buyPlan.entries.length > 0 && (
                          <table className="plan-table">
                            <tbody>
                              {report.buyPlan.entries.map((e) => (
                                <tr key={e.label}>
                                  <td>추가 매수 참고 — {e.label}</td>
                                  <td className="num">
                                    {e.price.toLocaleString()}원
                                    <span className="dim"> ({(((e.price - quote.price) / quote.price) * 100).toFixed(1)}%)</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    ) : (
                      /* 미보유 모드 — 기존 신규 진입 플랜 + 포지션 입력 */
                      <>
                        {posFormOpen ? (
                          <PositionForm onSave={savePosition} onCancel={() => setPosFormOpen(false)} />
                        ) : (
                          <button className="pos-add-btn" onClick={() => setPosFormOpen(true)}>
                            + 보유 포지션 입력 (이미 보유 중이라면)
                          </button>
                        )}
                        <div className="plan-card">
                          <div className="plan-stance">{report.buyPlan.stance}</div>
                          {report.buyPlan.entries.length > 0 && quote && (
                            <table className="plan-table">
                              <tbody>
                                {report.buyPlan.entries.map((e) => (
                                  <tr key={e.label}>
                                    <td>{e.label}</td>
                                    <td className="num">
                                      {e.price.toLocaleString()}원
                                      <span className="dim"> ({(((e.price - quote.price) / quote.price) * 100).toFixed(1)}%)</span>
                                    </td>
                                  </tr>
                                ))}
                                {report.buyPlan.stop !== null && (
                                  <tr>
                                    <td className="down">손절선</td>
                                    <td className="num down">
                                      {report.buyPlan.stop.toLocaleString()}원
                                      <span className="dim"> ({(((report.buyPlan.stop - quote.price) / quote.price) * 100).toFixed(1)}%)</span>
                                    </td>
                                  </tr>
                                )}
                              </tbody>
                            </table>
                          )}
                          <p className="strategy">{report.buyPlan.rationale}</p>
                        </div>
                      </>
                    )}
                    <div className={`verdict ${report.verdict === "매수 우위" ? "up" : report.verdict === "매도 우위" ? "down" : ""}`}>
                      {report.verdict}
                      <span className="dim num"> (점수 {report.score > 0 ? "+" : ""}{report.score})</span>
                    </div>
                    <p className="strategy">{report.strategy}</p>
                    {report.groups.map((g) => (
                      <div key={g.name}>
                        <div className="group-name">{g.name}</div>
                        <ul className="checks">
                          {g.checks.map((c, i) => (
                            <li key={`${c.name}-${i}`}>
                              <b className={c.dir > 0 ? "up" : c.dir < 0 ? "down" : "dim"}>
                                {c.dir > 0 ? "▲" : c.dir < 0 ? "▼" : "―"}
                              </b>
                              <span className="check-name">{c.name}</span>
                              <span>{c.detail}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    <div className="risk-box">
                      <div className="group-name">리스크 관리</div>
                      <ul className="checks">
                        {report.risk.stopAtr !== null && quote && (
                          <li>
                            <b className="dim">■</b>
                            <span className="check-name">ATR 손절</span>
                            <span className="num">
                              {Math.round(report.risk.stopAtr).toLocaleString()}원 (현재가 −2×ATR,{" "}
                              {(((report.risk.stopAtr - quote.price) / quote.price) * 100).toFixed(1)}%)
                            </span>
                          </li>
                        )}
                        {report.risk.stopSupport !== null && quote && (
                          <li>
                            <b className="dim">■</b>
                            <span className="check-name">지지 손절</span>
                            <span className="num">
                              {report.risk.stopSupport.toLocaleString()}원 이탈 시 (
                              {(((report.risk.stopSupport - quote.price) / quote.price) * 100).toFixed(1)}%)
                            </span>
                          </li>
                        )}
                        <li>
                          <b className="dim">■</b>
                          <span className="check-name">원칙</span>
                          <span>손실은 짧게, 수익은 길게 — 신호는 확률 도구이지 예측이 아닙니다.</span>
                        </li>
                      </ul>
                    </div>
                  </>
                ) : (
                  <div className="dim">{chart.loading ? "불러오는 중…" : "차트 데이터 대기 중"}</div>
                )}
              </section>
            </div>

            <div className="grid2">
              <Panel
                title="분기 실적 · 전망"
                note="단위: 억원, EPS 원 · E = 컨센서스 (출처: 네이버증권/FnGuide)"
                state={cons}
                render={(c) => <FinTableView table={c.quarter} />}
              />
              <Panel
                title="연간 실적 · 전망"
                note="단위: 억원, EPS 원 · E = 컨센서스"
                state={cons}
                render={(c) => <FinTableView table={c.annual} />}
              />
            </div>

            <div className="grid2">
              <Panel
                title="애널리스트 목표주가"
                note="최근 1년 투자의견 · 괴리율 = 목표가 대비 전일종가 (출처: 한국투자증권)"
                state={research}
                render={(r) => {
                  if (!r.opinions || r.opinions.length === 0) {
                    return <div className="dim">투자의견 없음 (커버리지 없는 종목이거나 조회 실패)</div>;
                  }
                  const recent = r.opinions.slice(0, 10);
                  const avg = Math.round(recent.reduce((a, o) => a + o.targetPrice, 0) / recent.length);
                  return (
                    <>
                      {quote && (
                        <p className="strategy num">
                          최근 {recent.length}건 평균 목표가 {avg.toLocaleString()}원 · 상승여력{" "}
                          <b className={signCls(avg - quote.price)}>
                            {(((avg - quote.price) / quote.price) * 100).toFixed(1)}%
                          </b>
                        </p>
                      )}
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>날짜</th>
                              <th>증권사</th>
                              <th>의견</th>
                              <th className="num">목표가</th>
                              <th className="num">괴리율</th>
                            </tr>
                          </thead>
                          <tbody>
                            {r.opinions.slice(0, 15).map((o, i) => (
                              <tr key={`${o.date}-${o.broker}-${i}`}>
                                <td className="num">{fmtMd(o.date)}</td>
                                <td>{o.broker}</td>
                                <td className={opnnCls(o.opinion)}>
                                  {o.opinion}
                                  {o.opinion !== o.prevOpinion && (
                                    <span className="dim"> ← {o.prevOpinion}</span>
                                  )}
                                </td>
                                <td className="num">{o.targetPrice.toLocaleString()}</td>
                                <td className="num">{o.gapPct.toFixed(1)}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                }}
              />
              <Panel
                title="최신 리포트"
                note="네이버 리서치 · 요약은 리포트 원문 헤드라인"
                state={research}
                render={(r) =>
                  !r.reports || r.reports.length === 0 ? (
                    <div className="dim">리포트 없음 (커버리지 없는 종목이거나 조회 실패)</div>
                  ) : (
                    <div>
                      {r.reports.map((p) => (
                        <div key={p.nid} className="list-item">
                          <a
                            href={`https://finance.naver.com/research/company_read.naver?nid=${p.nid}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {p.title}
                          </a>
                          {p.summary && <div className="report-summary">{p.summary}</div>}
                          <div className="meta">
                            {p.broker} · {p.date}
                            {p.pdf && (
                              <>
                                {" · "}
                                <a href={p.pdf} target="_blank" rel="noreferrer">
                                  PDF
                                </a>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                }
              />
            </div>

            <div className="grid2">
              <Panel
                title="최근 공시"
                state={disc}
                render={(items) =>
                  items.length === 0 ? (
                    <div className="dim">최근 1년 공시 없음</div>
                  ) : (
                    <div>
                      {items.map((d) => (
                        <div key={d.no} className="list-item">
                          <a
                            href={`https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${d.no}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {d.title.trim()}
                          </a>
                          <div className="meta num">
                            {d.date.slice(0, 4)}-{d.date.slice(4, 6)}-{d.date.slice(6)} · {d.filer}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                }
              />
              <Panel
                title="뉴스"
                state={news}
                render={(items) => (
                  <div>
                    {items.map((n) => (
                      <div key={n.link} className="list-item">
                        <a href={n.link} target="_blank" rel="noreferrer">
                          {n.title}
                        </a>
                        <div className="meta">{new Date(n.date).toLocaleString("ko-KR")}</div>
                      </div>
                    ))}
                  </div>
                )}
              />
            </div>

            <div className="grid2">
              <Panel
                title="투자자별 매매동향"
                note="일별 순매수, 단위: 주 · 당일분은 장 종료 후 반영 (출처: 한국투자증권)"
                state={flows}
                render={(f) =>
                  !f.investors || f.investors.length === 0 ? (
                    <div className="dim">투자자 매매동향 조회 실패</div>
                  ) : (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>날짜</th>
                            <th className="num">외국인</th>
                            <th className="num">기관</th>
                            <th className="num">개인</th>
                          </tr>
                        </thead>
                        <tbody>
                          {f.investors.slice(0, 20).map((r) => (
                            <tr key={r.date}>
                              <td className="num">{fmtMd(r.date)}</td>
                              <td className={`num ${signCls(r.foreign)}`}>{fmtSigned(r.foreign)}</td>
                              <td className={`num ${signCls(r.institution)}`}>{fmtSigned(r.institution)}</td>
                              <td className={`num ${signCls(r.individual)}`}>{fmtSigned(r.individual)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                }
              />
              <Panel
                title="신용잔고 · 공매도"
                note="신용잔고: 융자잔고(주) · 잔고율 % / 공매도: 체결량(주) · 거래량 비중 %"
                state={flows}
                render={(f) => {
                  if ((!f.credit || f.credit.length === 0) && (!f.shortSale || f.shortSale.length === 0)) {
                    return <div className="dim">신용잔고/공매도 조회 실패</div>;
                  }
                  const dates = (f.shortSale?.length ? f.shortSale : f.credit!).slice(0, 20).map((r) => r.date);
                  const creditBy = new Map((f.credit ?? []).map((c) => [c.date, c]));
                  const shortBy = new Map((f.shortSale ?? []).map((s) => [s.date, s]));
                  return (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>날짜</th>
                            <th className="num">신용잔고</th>
                            <th className="num">잔고율</th>
                            <th className="num">공매도량</th>
                            <th className="num">비중</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dates.map((d) => {
                            const c = creditBy.get(d);
                            const s = shortBy.get(d);
                            return (
                              <tr key={d}>
                                <td className="num">{fmtMd(d)}</td>
                                <td className="num">{c ? c.balance.toLocaleString() : "-"}</td>
                                <td className="num">{c ? `${c.ratio.toFixed(2)}%` : "-"}</td>
                                <td className="num">{s ? s.volume.toLocaleString() : "-"}</td>
                                <td className="num">{s ? `${s.ratio.toFixed(2)}%` : "-"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                }}
              />
            </div>

            <div className="grid2">
              <Panel
                title="종목토론실"
                note="네이버 · 개인투자자 여론 — 극단적 표현이 많아 어조는 참고용"
                state={community}
                render={(c) =>
                  !c.board || c.board.length === 0 ? (
                    <div className="dim">종목토론실 조회 실패</div>
                  ) : (
                    <div>
                      <a
                        className="board-link"
                        href={`https://finance.naver.com/item/board.naver?code=${sel.code}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        게시판 전체 보기 ↗
                      </a>
                      {c.board.slice(0, 15).map((p, i) => (
                        <div key={`${p.date}-${i}`} className="list-item">
                          {p.title}
                          <div className="meta num">{p.date}</div>
                        </div>
                      ))}
                    </div>
                  )
                }
              />
              <Panel
                title="카페 · 블로그"
                note={`네이버 '${sel.name}' 검색, 최신순 — 무관한 글이 섞일 수 있음`}
                state={community}
                render={(c) => {
                  const posts = [
                    ...(c.cafe ?? []).slice(0, 8).map((p) => ({ ...p, src: "카페" })),
                    ...(c.blog ?? []).slice(0, 8).map((p) => ({ ...p, src: "블로그" })),
                  ];
                  return posts.length === 0 ? (
                    <div className="dim">카페/블로그 조회 실패</div>
                  ) : (
                    <div>
                      {posts.map((p) => (
                        <div key={p.link} className="list-item">
                          <a href={p.link} target="_blank" rel="noreferrer">
                            {p.title}
                          </a>
                          <div className="meta">
                            [{p.src}] {p.desc.slice(0, 80)}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                }}
              />
            </div>

            <AgentPanel code={sel.code} localVerdict={report?.verdict} />
          </>
        )}
      </main>
    </>
  );
}
