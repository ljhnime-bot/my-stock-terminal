"use client";

import { useEffect, useState } from "react";
import type { IndexQuote, MarketFlowDaily, RankedStock } from "@/lib/kis";
import type { DramData } from "@/lib/dram";

type MarketData = {
  kospi: IndexQuote | null;
  kosdaq: IndexQuote | null;
  kospiFlow: MarketFlowDaily[] | null;
  kosdaqFlow: MarketFlowDaily[] | null;
  volumeTop: RankedStock[] | null;
  gainers: RankedStock[] | null;
  losers: RankedStock[] | null;
};

const cls = (v: number) => (v > 0 ? "up" : v < 0 ? "down" : "");
const signed = (v: number) => (v > 0 ? "+" : "") + v.toLocaleString();
const fmtMd = (d: string) => `${d.slice(4, 6)}-${d.slice(6)}`;
const fmtAmount = (백만: number) => {
  const 억 = 백만 / 100;
  return 억 >= 10000 ? `${(억 / 10000).toFixed(1)}조` : `${Math.round(억).toLocaleString()}억`;
};

function IndexCard({ name, q }: { name: string; q: IndexQuote | null }) {
  return (
    <section className="panel">
      <h3>{name}</h3>
      {!q ? (
        <div className="dim">조회 실패</div>
      ) : (
        <>
          <div className={`index-value num ${cls(q.change)}`}>
            {q.value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className={`num ${cls(q.change)}`}>
            {q.change > 0 ? "▲" : q.change < 0 ? "▼" : ""}
            {Math.abs(q.change).toFixed(2)} ({q.changePct.toFixed(2)}%)
          </div>
          <div className="dim index-sub num">거래대금 {fmtAmount(q.amount)}</div>
        </>
      )}
    </section>
  );
}

function FlowPanel({ kospi, kosdaq }: { kospi: MarketFlowDaily[] | null; kosdaq: MarketFlowDaily[] | null }) {
  const k = kospi?.[0];
  const q = kosdaq?.[0];
  return (
    <section className="panel">
      <h3>
        투자자별 매매동향
        <em>순매수 거래대금, 단위: 억원{k && ` · ${fmtMd(k.date)} 기준`}</em>
      </h3>
      {!k && !q ? (
        <div className="dim">조회 실패</div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>시장</th>
              <th className="num">외국인</th>
              <th className="num">기관</th>
              <th className="num">개인</th>
            </tr>
          </thead>
          <tbody>
            {k && (
              <tr>
                <td>KOSPI</td>
                <td className={`num ${cls(k.foreign)}`}>{signed(k.foreign)}</td>
                <td className={`num ${cls(k.institution)}`}>{signed(k.institution)}</td>
                <td className={`num ${cls(k.individual)}`}>{signed(k.individual)}</td>
              </tr>
            )}
            {q && (
              <tr>
                <td>KOSDAQ</td>
                <td className={`num ${cls(q.foreign)}`}>{signed(q.foreign)}</td>
                <td className={`num ${cls(q.institution)}`}>{signed(q.institution)}</td>
                <td className={`num ${cls(q.individual)}`}>{signed(q.individual)}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </section>
  );
}

function DramCard() {
  const [data, setData] = useState<DramData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/dram")
      .then((res) => res.json())
      .then((d) => alive && (d.error ? setError(d.error) : setData(d)))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section className="panel">
      <h3>
        메모리(DRAM) 현물가
        <em>DRAMeXchange 세션 평균, USD{data && ` · ${data.updatedAt}`}</em>
      </h3>
      {error && <div className="dim">조회 실패 — {error}</div>}
      {!data && !error && <div className="dim">불러오는 중…</div>}
      {data && (
        <>
          <table>
            <thead>
              <tr>
                <th>품목</th>
                <th className="num">평균가</th>
                <th className="num">세션 대비</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((i) => (
                <tr key={i.name}>
                  <td>{i.name}</td>
                  <td className="num">${i.avg}</td>
                  <td className={`num ${cls(i.changePct)}`}>
                    {i.changePct > 0 ? "+" : ""}
                    {i.changePct.toFixed(2)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(data.dxi || data.customs) && (
            <div className="dim index-sub num">
              {data.dxi && (
                <>
                  DXI {Math.round(data.dxi.value).toLocaleString()}{" "}
                  <b className={cls(data.dxi.changePct)}>
                    {data.dxi.changePct > 0 ? "+" : ""}
                    {data.dxi.changePct.toFixed(2)}%
                  </b>
                </>
              )}
              {data.dxi && data.customs && " · "}
              {data.customs && data.customs.length > 0 && (() => {
                const c = data.customs[data.customs.length - 1];
                return `수출단가(${c.month.slice(5)}월) $${c.dram}k/kg`;
              })()}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function RankTable({ title, rows, onSelect }: {
  title: string;
  rows: RankedStock[] | null;
  onSelect: (code: string) => void;
}) {
  return (
    <section className="panel">
      <h3>{title}</h3>
      {!rows || rows.length === 0 ? (
        <div className="dim">조회 실패</div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>종목</th>
              <th className="num">현재가</th>
              <th className="num">등락률</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 10).map((r) => (
              <tr key={r.code} className="clickable" onClick={() => onSelect(r.code)}>
                <td>{r.name}</td>
                <td className="num">{r.price.toLocaleString()}</td>
                <td className={`num ${cls(r.changePct)}`}>{r.changePct.toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function MarketDashboard({ onSelect }: { onSelect: (code: string) => void }) {
  const [data, setData] = useState<MarketData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/market")
      .then((res) => res.json())
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  if (error) return <div className="error">{error}</div>;
  if (!data) return <div className="dim empty">시장 데이터 불러오는 중…</div>;

  return (
    <>
      <div className="grid3">
        <IndexCard name="KOSPI" q={data.kospi} />
        <IndexCard name="KOSDAQ" q={data.kosdaq} />
        <FlowPanel kospi={data.kospiFlow} kosdaq={data.kosdaqFlow} />
      </div>
      <div className="grid3">
        <RankTable title="등락률 상위" rows={data.gainers} onSelect={onSelect} />
        <RankTable title="등락률 하위" rows={data.losers} onSelect={onSelect} />
        <RankTable title="거래량 상위" rows={data.volumeTop} onSelect={onSelect} />
      </div>
      <DramCard />
    </>
  );
}
