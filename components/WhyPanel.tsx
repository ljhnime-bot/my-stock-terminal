"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type WhyStatus = {
  status: "none" | "done" | "error";
  analysis?: string;
  quote?: { price: number; change: number; changePct: number };
  generatedAt?: string;
  error?: string;
};

// 장중(KST 월~금 09:00~15:30) 여부 — 자동 갱신은 장중에만 호출
function isMarketOpen(): boolean {
  const now = new Date();
  const day = now.getDay();
  if (day === 0 || day === 6) return false;
  const hm = now.getHours() * 100 + now.getMinutes();
  return hm >= 900 && hm <= 1530;
}

export default function WhyPanel({ code, name }: { code: string; name: string }) {
  const [res, setRes] = useState<WhyStatus>({ status: "none" });
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [auto, setAuto] = useState(false);
  const loadingRef = useRef(false); // 자동 갱신 인터벌의 중복 실행 방지

  // 종목 변경 시 캐시된 직전 분석 로드
  useEffect(() => {
    let alive = true;
    setRes({ status: "none" });
    setAuto(false);
    fetch(`/api/why/${code}`)
      .then((r) => r.json())
      .then((d) => alive && setRes(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [code]);

  const run = async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      const r = await fetch(`/api/why/${code}?name=${encodeURIComponent(name)}`, { method: "POST" });
      setRes(await r.json());
    } catch (e) {
      setRes({ status: "error", error: (e as Error).message });
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  };

  // 분석 중 경과 초 표시
  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1_000);
    return () => clearInterval(t);
  }, [loading]);

  // 자동 갱신: 켜는 즉시 1회 + 5분마다, 장중에만
  useEffect(() => {
    if (!auto) return;
    if (isMarketOpen()) run();
    const t = setInterval(() => {
      if (isMarketOpen()) run();
    }, 5 * 60_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, code]);

  return (
    <section className="panel">
      <h3>
        왜 움직이나
        <em>당일 분봉·지수·뉴스·공시·종목토론실 기반 AI 원인 추정 · 참고용</em>
      </h3>

      <div className="agent-head">
        <button className="agent-btn small" onClick={run} disabled={loading}>
          {loading ? `분석 중… ${elapsed}초` : res.status === "done" ? "다시 분석" : "지금 분석"}
        </button>
        <label className="dim auto-toggle">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
          장중 5분마다 자동 갱신
        </label>
        {res.status === "done" && res.generatedAt && (
          <span className="dim num">
            {new Date(res.generatedAt).toLocaleTimeString("ko-KR", { hour12: false })} 기준
            {res.quote && ` · ${res.quote.price.toLocaleString()}원 (${res.quote.changePct.toFixed(2)}%)`}
          </span>
        )}
      </div>

      {res.status === "error" && <div className="error">{res.error}</div>}

      {res.status === "done" && res.analysis && (
        <div className="md">
          {/* singleTilde: false — "75~80%" 같은 범위 표기가 취소선으로 바뀌는 것 방지 */}
          <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }]]}>{res.analysis}</ReactMarkdown>
        </div>
      )}

      {res.status === "none" && !loading && (
        <p className="dim">버튼을 누르면 지금 이 종목이 왜 오르고/내리는지 AI가 추정합니다 (10~20초).</p>
      )}
    </section>
  );
}
