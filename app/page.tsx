"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { Candle, Quote, PriceDetail } from "@/lib/kis";
import type { Corp, Disclosure } from "@/lib/dart";
import type { NewsItem } from "@/lib/naver";
import type { Consensus, FinTable } from "@/lib/consensus";
import { analyze } from "@/lib/indicators";

const Chart = dynamic(() => import("@/components/Chart"), { ssr: false });
const AgentPanel = dynamic(() => import("@/components/AgentPanel"), { ssr: false });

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

export default function Home() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Corp[]>([]);
  const [sel, setSel] = useState<Corp | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");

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

  const quote = chart.data?.quote;
  const detail = chart.data?.detail;
  const forward = cons.data?.forward;
  const upDown = quote ? (quote.change > 0 ? "up" : quote.change < 0 ? "down" : "") : "";

  const report = useMemo(
    () => (chart.data && chart.data.candles.length > 60 ? analyze(chart.data.candles) : null),
    [chart.data]
  );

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
        <button className="theme-toggle" onClick={toggleTheme} title="라이트/다크 전환">
          {theme === "dark" ? "☀" : "🌙"}
        </button>
      </header>

      <main className="main">
        {!sel && (
          <div className="empty">
            <p>종목을 검색하면 시세 · 차트 분석 · 실적 전망 · 공시 · 뉴스가 한 화면에 표시됩니다</p>
          </div>
        )}

        {sel && (
          <>
            <div className="quote-head">
              <h2>{sel.name}</h2>
              <span className="dim num">{sel.code}</span>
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

            <div className="chart-row">
              <Panel
                title="차트 분석"
                note="일봉 2년 · MA 5/20/60/120 · 볼린저(20,2σ) · RSI(14) · MACD(12,26,9) · 지지/저항"
                state={chart}
                render={(d) => (
                  <Chart
                    candles={d.candles}
                    levels={report?.levels}
                    plan={report ? { entries: report.buyPlan.entries, stop: report.buyPlan.stop } : undefined}
                    theme={theme}
                  />
                )}
              />

              <section className="panel">
                <h3>기술적 분석<em>룰 기반 참고 지표 — 투자 판단의 책임은 본인에게 있습니다</em></h3>
                {report ? (
                  <>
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

            <AgentPanel code={sel.code} localVerdict={report?.verdict} />
          </>
        )}
      </main>
    </>
  );
}
