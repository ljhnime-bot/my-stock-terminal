"use client";

import { useEffect, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  ColorType,
  LineStyle,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle } from "@/lib/kis";
import { sma, rsi, macd, bollinger, type Series } from "@/lib/indicators";

// Coinbase DS 시맨틱 색 — 한국식 등락 (dataviz 검증 통과: 라이트/다크)
const UP = "#cf202f";
const DOWN = "#0052ff";
// 이동평균선 팔레트 (dataviz 검증 통과: 라이트/다크)
export const MA_COLORS: Record<number, string> = {
  5: "#d97706",
  20: "#0d9488",
  60: "#db2777",
  120: "#8b5cf6",
};

const CHART_THEME = {
  light: { grid: "#eef0f3", axis: "#7c828a", border: "#dee1e6", bb: "#a8acb3", level: "#dee1e6" },
  dark: { grid: "#1e2126", axis: "#7c828a", border: "#2a2d33", bb: "#5b616e", level: "#2a2d33" },
};

function lineData(candles: Candle[], series: Series) {
  const out: { time: string; value: number }[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (series[i] !== null) out.push({ time: candles[i].time, value: series[i]! });
  }
  return out;
}

type Levels = { support: number | null; resistance: number | null };
type Plan = { entries: { label: string; price: number }[]; stop: number | null };

export default function Chart({
  candles,
  levels,
  plan,
  position,
  theme = "light",
}: {
  candles: Candle[];
  levels?: Levels;
  plan?: Plan;
  position?: { entryPrice: number }; // 사용자 보유 진입가 수평선
  theme?: "light" | "dark";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<Candle | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const T = CHART_THEME[theme];
    const chart = createChart(ref.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: T.axis,
        fontSize: 11,
        panes: { separatorColor: T.grid, separatorHoverColor: T.border },
      },
      grid: {
        vertLines: { color: T.grid },
        horzLines: { color: T.grid },
      },
      rightPriceScale: { borderColor: T.border },
      timeScale: { borderColor: T.border },
      crosshair: { horzLine: { labelVisible: true } },
    });

    const closes = candles.map((c) => c.close);
    const quiet = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };

    // ── 메인 창: 캔들 + 거래량 + 이동평균 + 볼린저 ──
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderUpColor: UP,
      borderDownColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
    });
    candleSeries.setData(
      candles.map(({ time, open, high, low, close }) => ({ time, open, high, low, close }))
    );

    // 지지/저항 수평선
    if (levels?.support) {
      candleSeries.createPriceLine({
        price: levels.support,
        color: "#0d9488",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "지지",
      });
    }
    if (levels?.resistance) {
      candleSeries.createPriceLine({
        price: levels.resistance,
        color: "#d97706",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "저항",
      });
    }

    // 매수 플랜: 매수선(1차/2차) + 손절선
    plan?.entries.forEach((e, i) => {
      candleSeries.createPriceLine({
        price: e.price,
        color: "#0d9488",
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: `매수${i + 1}`,
      });
    });
    if (plan?.stop) {
      candleSeries.createPriceLine({
        price: plan.stop,
        color: UP,
        lineWidth: 1,
        lineStyle: LineStyle.LargeDashed,
        axisLabelVisible: true,
        title: "손절",
      });
    }

    // 보유 포지션: 내 진입가 (MA·MACD와 겹치지 않는 색)
    if (position) {
      candleSeries.createPriceLine({
        price: position.entryPrice,
        color: "#0891b2",
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: "내 진입",
      });
    }

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceScaleId: "vol",
      priceFormat: { type: "volume" },
      ...quiet,
    });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    volumeSeries.setData(
      candles.map((c) => ({
        time: c.time,
        value: c.volume,
        color: c.close >= c.open ? `${UP}33` : `${DOWN}33`,
      }))
    );

    for (const period of [5, 20, 60, 120]) {
      const s = chart.addSeries(LineSeries, {
        color: MA_COLORS[period],
        lineWidth: period === 20 ? 2 : 1,
        ...quiet,
      });
      s.setData(lineData(candles, sma(closes, period)));
    }

    const bb = bollinger(closes);
    for (const band of [bb.upper, bb.lower]) {
      const s = chart.addSeries(LineSeries, {
        color: T.bb,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        ...quiet,
      });
      s.setData(lineData(candles, band));
    }

    // ── 보조창 1: RSI ──
    const rsiSeries = chart.addSeries(LineSeries, { color: "#d97706", lineWidth: 2, ...quiet }, 1);
    rsiSeries.setData(lineData(candles, rsi(closes)));
    for (const level of [70, 30]) {
      rsiSeries.createPriceLine({
        price: level,
        color: T.bb,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "",
      });
    }

    // ── 보조창 2: MACD ──
    const { macdLine, signal, hist } = macd(closes);
    const histSeries = chart.addSeries(HistogramSeries, { ...quiet }, 2);
    histSeries.setData(
      lineData(candles, hist).map((d) => ({ ...d, color: d.value >= 0 ? `${UP}66` : `${DOWN}66` }))
    );
    const macdSeries = chart.addSeries(LineSeries, { color: "#d97706", lineWidth: 1, ...quiet }, 2);
    macdSeries.setData(lineData(candles, macdLine));
    const sigSeries = chart.addSeries(LineSeries, { color: "#8b5cf6", lineWidth: 1, ...quiet }, 2);
    sigSeries.setData(lineData(candles, signal));

    const panes = chart.panes();
    if (panes[1]) panes[1].setStretchFactor(22);
    if (panes[2]) panes[2].setStretchFactor(22);
    panes[0].setStretchFactor(100);

    // 크로스헤어 → OHLC 판독값
    const byTime = new Map(candles.map((c) => [c.time, c]));
    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHover(null);
        return;
      }
      const t =
        typeof param.time === "string"
          ? param.time
          : new Date((param.time as UTCTimestamp) * 1000).toISOString().slice(0, 10);
      setHover(byTime.get(t) ?? null);
    });

    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [candles, levels, plan, position, theme]);

  const readout = hover ?? candles[candles.length - 1];

  return (
    <div style={{ position: "relative" }}>
      <div className="chart-legend">
        {[5, 20, 60, 120].map((p) => (
          <span key={p}>
            <i style={{ background: MA_COLORS[p] }} /> MA{p}
          </span>
        ))}
        <span>
          <i style={{ background: CHART_THEME[theme].bb }} /> BB(20,2σ)
        </span>
        {readout && (
          <span className="ohlc num">
            {readout.time} · 시 {readout.open.toLocaleString()} 고 {readout.high.toLocaleString()} 저{" "}
            {readout.low.toLocaleString()} 종{" "}
            <b className={readout.close >= readout.open ? "up" : "down"}>
              {readout.close.toLocaleString()}
            </b>{" "}
            량 {readout.volume.toLocaleString()}
          </span>
        )}
      </div>
      <div ref={ref} style={{ width: "100%", height: 560 }} />
    </div>
  );
}
