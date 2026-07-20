// 기술적 지표 계산 (순수 함수 — 서버/클라이언트 공용)

export type Series = (number | null)[];

export function sma(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

// null이 섞인 시리즈용 SMA (스토캐스틱 %K 평활 등)
function smaSeries(src: Series, period: number): Series {
  const out: Series = new Array(src.length).fill(null);
  for (let i = period - 1; i < src.length; i++) {
    let sum = 0;
    let ok = true;
    for (let j = i - period + 1; j <= i; j++) {
      if (src[j] === null) {
        ok = false;
        break;
      }
      sum += src[j]!;
    }
    if (ok) out[i] = sum / period;
  }
  return out;
}

export function ema(values: number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let prev: number | null = null;
  for (let i = 0; i < values.length; i++) {
    prev = prev === null ? values[i] : values[i] * k + prev * (1 - k);
    if (i >= period - 1) out[i] = prev;
  }
  return out;
}

// Wilder 방식 RSI
export function rsi(closes: number[], period = 14): Series {
  const out: Series = new Array(closes.length).fill(null);
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = Math.max(diff, 0);
    const loss = Math.max(-diff, 0);
    if (i <= period) {
      avgGain += gain / period;
      avgLoss += loss / period;
      if (i === period) out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
  }
  return out;
}

export function macd(closes: number[], fast = 12, slow = 26, signalPeriod = 9) {
  const f = ema(closes, fast);
  const s = ema(closes, slow);
  const macdLine: Series = closes.map((_, i) =>
    f[i] !== null && s[i] !== null ? f[i]! - s[i]! : null
  );
  const defined = macdLine.filter((v): v is number => v !== null);
  const sigDefined = ema(defined, signalPeriod);
  const signal: Series = new Array(closes.length).fill(null);
  let j = 0;
  for (let i = 0; i < closes.length; i++) {
    if (macdLine[i] !== null) signal[i] = sigDefined[j++];
  }
  const hist: Series = macdLine.map((v, i) =>
    v !== null && signal[i] !== null ? v - signal[i]! : null
  );
  return { macdLine, signal, hist };
}

export function bollinger(closes: number[], period = 20, mult = 2) {
  const mid = sma(closes, period);
  const upper: Series = new Array(closes.length).fill(null);
  const lower: Series = new Array(closes.length).fill(null);
  for (let i = 0; i < closes.length; i++) {
    if (mid[i] === null) continue;
    const slice = closes.slice(i - period + 1, i + 1);
    const m = mid[i]!;
    const sd = Math.sqrt(slice.reduce((a, v) => a + (v - m) ** 2, 0) / period);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { upper, mid, lower };
}

// 스토캐스틱 슬로우 (14, 3, 3)
export function stochastic(highs: number[], lows: number[], closes: number[], period = 14, smoothK = 3, smoothD = 3) {
  const fastK: Series = new Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      hh = Math.max(hh, highs[j]);
      ll = Math.min(ll, lows[j]);
    }
    fastK[i] = hh === ll ? 50 : ((closes[i] - ll) / (hh - ll)) * 100;
  }
  const k = smaSeries(fastK, smoothK);
  const d = smaSeries(k, smoothD);
  return { k, d };
}

// OBV (누적 거래량 — 수급 방향 확인)
export function obv(closes: number[], volumes: number[]): number[] {
  const out: number[] = new Array(closes.length).fill(0);
  for (let i = 1; i < closes.length; i++) {
    out[i] =
      out[i - 1] +
      (closes[i] > closes[i - 1] ? volumes[i] : closes[i] < closes[i - 1] ? -volumes[i] : 0);
  }
  return out;
}

// ATR (Wilder) — 변동성 · 손절 기준
export function atr(highs: number[], lows: number[], closes: number[], period = 14): Series {
  const out: Series = new Array(closes.length).fill(null);
  let prev: number | null = null;
  let sum = 0;
  for (let i = 1; i < closes.length; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1])
    );
    if (i <= period) {
      sum += tr;
      if (i === period) {
        prev = sum / period;
        out[i] = prev;
      }
    } else {
      prev = (prev! * (period - 1) + tr) / period;
      out[i] = prev;
    }
  }
  return out;
}

// ADX (Wilder) — 추세 강도
export function adx(highs: number[], lows: number[], closes: number[], period = 14): Series {
  const n = closes.length;
  const out: Series = new Array(n).fill(null);
  if (n <= period * 2) return out;

  let smTR = 0;
  let smPlus = 0;
  let smMinus = 0;
  let adxVal: number | null = null;
  let dxSum = 0;
  let dxCount = 0;

  for (let i = 1; i < n; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1])
    );
    const upMove = highs[i] - highs[i - 1];
    const downMove = lows[i - 1] - lows[i];
    const plusDM = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDM = downMove > upMove && downMove > 0 ? downMove : 0;

    if (i <= period) {
      smTR += tr;
      smPlus += plusDM;
      smMinus += minusDM;
      if (i < period) continue;
    } else {
      smTR = smTR - smTR / period + tr;
      smPlus = smPlus - smPlus / period + plusDM;
      smMinus = smMinus - smMinus / period + minusDM;
    }

    const diPlus = smTR === 0 ? 0 : (100 * smPlus) / smTR;
    const diMinus = smTR === 0 ? 0 : (100 * smMinus) / smTR;
    const dx = diPlus + diMinus === 0 ? 0 : (100 * Math.abs(diPlus - diMinus)) / (diPlus + diMinus);

    if (adxVal === null) {
      dxSum += dx;
      dxCount++;
      if (dxCount === period) {
        adxVal = dxSum / period;
        out[i] = adxVal;
      }
    } else {
      adxVal = (adxVal * (period - 1) + dx) / period;
      out[i] = adxVal;
    }
  }
  return out;
}

// 스윙 고점/저점 (피벗) — 좌우 k봉보다 높은 고점 / 낮은 저점
export type Pivot = { index: number; price: number; type: "H" | "L" };

export function pivots(highs: number[], lows: number[], k = 4): Pivot[] {
  const out: Pivot[] = [];
  for (let i = k; i < highs.length - k; i++) {
    let isH = true;
    let isL = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      if (highs[j] >= highs[i]) isH = false;
      if (lows[j] <= lows[i]) isL = false;
      if (!isH && !isL) break;
    }
    if (isH) out.push({ index: i, price: highs[i], type: "H" });
    if (isL) out.push({ index: i, price: lows[i], type: "L" });
  }
  return out;
}

// ── 종합 분석 리포트 ──────────────────────────────────────

export type SignalCheck = { name: string; dir: 1 | 0 | -1; detail: string };
export type CheckGroup = { name: string; checks: SignalCheck[] };

export type BuyPlan = {
  stance: string;
  entries: { label: string; price: number }[];
  stop: number | null;
  rationale: string;
};

export type AnalysisReport = {
  verdict: "매수 우위" | "중립" | "매도 우위";
  score: number;
  trendState: string;
  strategy: string;
  groups: CheckGroup[];
  levels: { support: number | null; resistance: number | null };
  risk: { atrValue: number | null; stopAtr: number | null; stopSupport: number | null };
  buyPlan: BuyPlan;
};

type Ohlcv = { open: number; high: number; low: number; close: number; volume: number };

export function analyze(candles: Ohlcv[]): AnalysisReport {
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const vols = candles.map((c) => c.volume);
  const last = closes.length - 1;
  const c0 = closes[last];

  const piv = pivots(highs, lows).filter((p) => p.index >= last - 120);
  const pivHighs = piv.filter((p) => p.type === "H");
  const pivLows = piv.filter((p) => p.type === "L");

  // ── 그룹 1: 추세 ──
  const trendChecks: SignalCheck[] = [];

  // 추세 구조 (Higher High/Low vs Lower High/Low)
  let trendState = "판단 불가 (스윙 데이터 부족)";
  let trendDir: 1 | 0 | -1 = 0;
  if (pivHighs.length >= 2 && pivLows.length >= 2) {
    const [h1, h2] = pivHighs.slice(-2);
    const [l1, l2] = pivLows.slice(-2);
    const hh = h2.price > h1.price;
    const hl = l2.price > l1.price;
    if (hh && hl) {
      trendState = "상승추세 (고점·저점 동반 상승)";
      trendDir = 1;
    } else if (!hh && !hl) {
      trendState = "하락추세 (고점·저점 동반 하락)";
      trendDir = -1;
    } else {
      trendState = "횡보/혼조 (뚜렷한 방향 없음)";
    }
  }
  trendChecks.push({ name: "추세구조", dir: trendDir, detail: trendState });

  // 이동평균 배열
  const ma5 = sma(closes, 5);
  const ma20 = sma(closes, 20);
  const ma60 = sma(closes, 60);
  const ma120 = sma(closes, 120);
  if (ma60[last] !== null) {
    const aligned =
      ma120[last] !== null
        ? ma5[last]! > ma20[last]! && ma20[last]! > ma60[last]! && ma60[last]! > ma120[last]!
        : ma5[last]! > ma20[last]! && ma20[last]! > ma60[last]!;
    const reversed =
      ma120[last] !== null
        ? ma5[last]! < ma20[last]! && ma20[last]! < ma60[last]! && ma60[last]! < ma120[last]!
        : ma5[last]! < ma20[last]! && ma20[last]! < ma60[last]!;
    if (aligned) trendChecks.push({ name: "이평배열", dir: 1, detail: "정배열 (5>20>60>120) — 강한 상승추세" });
    else if (reversed) trendChecks.push({ name: "이평배열", dir: -1, detail: "역배열 (5<20<60<120) — 강한 하락추세" });
    else trendChecks.push({ name: "이평배열", dir: 0, detail: "이동평균 혼조" });
  }

  // 골든/데드 크로스
  let cross: SignalCheck = { name: "크로스", dir: 0, detail: "최근 5일 내 5×20일선 교차 없음" };
  for (let i = Math.max(1, last - 4); i <= last; i++) {
    if (ma5[i] === null || ma20[i] === null || ma5[i - 1] === null || ma20[i - 1] === null) continue;
    if (ma5[i - 1]! <= ma20[i - 1]! && ma5[i]! > ma20[i]!)
      cross = { name: "크로스", dir: 1, detail: "골든크로스 (5일선이 20일선 상향 돌파)" };
    else if (ma5[i - 1]! >= ma20[i - 1]! && ma5[i]! < ma20[i]!)
      cross = { name: "크로스", dir: -1, detail: "데드크로스 (5일선이 20일선 하향 돌파)" };
  }
  trendChecks.push(cross);

  // ADX — 추세 강도 (방향 없음, 판정 기준 조정에 사용)
  const adxNow = adx(highs, lows, closes)[last];
  if (adxNow !== null) {
    const grade = adxNow >= 40 ? "강한 추세" : adxNow >= 20 ? "보통 추세" : "약한 추세 (박스권 성격)";
    trendChecks.push({
      name: "ADX",
      dir: 0,
      detail: `ADX ${adxNow.toFixed(1)} — ${grade}${adxNow < 20 ? " · 추세 신호 신뢰도 낮음" : ""}`,
    });
  }

  // ── 그룹 2: 모멘텀 ──
  const momChecks: SignalCheck[] = [];

  const r = rsi(closes)[last];
  if (r !== null) {
    if (r >= 70) momChecks.push({ name: "RSI", dir: -1, detail: `RSI ${r.toFixed(1)} — 과매수` });
    else if (r <= 30) momChecks.push({ name: "RSI", dir: 1, detail: `RSI ${r.toFixed(1)} — 과매도 (반등 주시)` });
    else momChecks.push({ name: "RSI", dir: 0, detail: `RSI ${r.toFixed(1)} — 중립` });
  }

  const { k: stoK, d: stoD } = stochastic(highs, lows, closes);
  if (stoK[last] !== null && stoD[last] !== null) {
    const kv = stoK[last]!;
    const turnUp = stoK[last - 1] !== null && stoD[last - 1] !== null &&
      stoK[last - 1]! <= stoD[last - 1]! && kv > stoD[last]!;
    if (kv <= 20) momChecks.push({ name: "스토캐스틱", dir: 1, detail: `%K ${kv.toFixed(1)} — 과매도${turnUp ? " + %D 상향 교차" : ""}` });
    else if (kv >= 80) momChecks.push({ name: "스토캐스틱", dir: -1, detail: `%K ${kv.toFixed(1)} — 과매수` });
    else momChecks.push({ name: "스토캐스틱", dir: 0, detail: `%K ${kv.toFixed(1)} — 중립` });
  }

  const { hist } = macd(closes);
  let macdCheck: SignalCheck = {
    name: "MACD",
    dir: 0,
    detail: hist[last] !== null ? `히스토그램 ${hist[last]! >= 0 ? "양(+)" : "음(-)"} 유지 중` : "데이터 부족",
  };
  for (let i = Math.max(1, last - 2); i <= last; i++) {
    if (hist[i] === null || hist[i - 1] === null) continue;
    if (hist[i - 1]! <= 0 && hist[i]! > 0) macdCheck = { name: "MACD", dir: 1, detail: "히스토그램 양(+) 전환 — 상승 모멘텀" };
    else if (hist[i - 1]! >= 0 && hist[i]! < 0) macdCheck = { name: "MACD", dir: -1, detail: "히스토그램 음(-) 전환 — 하락 모멘텀" };
  }
  momChecks.push(macdCheck);

  // ── 그룹 3: 수급 (거래량) ──
  const volChecks: SignalCheck[] = [];

  if (candles.length > 21) {
    const avg20 = vols.slice(-21, -1).reduce((a, v) => a + v, 0) / 20;
    const ratio = vols[last] / avg20;
    const today = candles[last];
    if (ratio > 2) {
      const dir = today.close >= today.open ? 1 : -1;
      volChecks.push({
        name: "거래량",
        dir,
        detail: `20일 평균 대비 ${ratio.toFixed(1)}배 급증 (${dir > 0 ? "양봉" : "음봉"} 동반)${ratio > 3 ? " — 새 추세 시작 가능성" : ""}`,
      });
    } else {
      volChecks.push({ name: "거래량", dir: 0, detail: `20일 평균 대비 ${ratio.toFixed(1)}배 — 평이` });
    }
  }

  // OBV — 가격과 수급의 일치/다이버전스 (20일 전 대비)
  if (candles.length > 21) {
    const o = obv(closes, vols);
    const obvUp = o[last] > o[last - 20];
    const priceUp = c0 > closes[last - 20];
    if (priceUp && obvUp) volChecks.push({ name: "OBV", dir: 1, detail: "가격 상승 + OBV 상승 — 수급이 추세를 확인" });
    else if (priceUp && !obvUp) volChecks.push({ name: "OBV", dir: -1, detail: "가격 상승 + OBV 하락 — 약세 다이버전스 경계" });
    else if (!priceUp && obvUp) volChecks.push({ name: "OBV", dir: 1, detail: "가격 하락 + OBV 상승 — 매집 가능성" });
    else volChecks.push({ name: "OBV", dir: -1, detail: "가격 하락 + OBV 하락 — 매도 수급 확인" });
  }

  // ── 그룹 4: 가격 위치 (지지·저항·밴드·피보나치) ──
  const posChecks: SignalCheck[] = [];

  const support = pivLows.filter((p) => p.price < c0).reduce<number | null>((a, p) => (a === null || p.price > a ? p.price : a), null);
  const resistance = pivHighs.filter((p) => p.price > c0).reduce<number | null>((a, p) => (a === null || p.price < a ? p.price : a), null);

  // 돌파 / 가짜 돌파
  const oldHighs = pivHighs.filter((p) => p.index < last - 4);
  const priorResistance = oldHighs.length ? Math.max(...oldHighs.map((p) => p.price)) : null;
  if (priorResistance !== null && c0 > priorResistance && closes[last - 5] <= priorResistance) {
    const avg20 = vols.slice(-21, -1).reduce((a, v) => a + v, 0) / 20;
    const withVol = vols[last] > avg20 * 1.5;
    posChecks.push({
      name: "돌파",
      dir: withVol ? 1 : 0,
      detail: withVol
        ? `전고점(${priorResistance.toLocaleString()}) 거래량 동반 돌파 — 기존 저항이 지지로 전환 기대`
        : `전고점(${priorResistance.toLocaleString()}) 돌파했으나 거래량 미동반 — 신뢰 낮음`,
    });
  } else if (resistance !== null && highs[last] > resistance && c0 < resistance) {
    posChecks.push({ name: "돌파", dir: -1, detail: `저항(${resistance.toLocaleString()}) 장중 돌파 후 종가 회귀 — 가짜 돌파 주의` });
  } else {
    posChecks.push({
      name: "지지저항",
      dir: 0,
      detail: `지지 ${support?.toLocaleString() ?? "없음"} / 저항 ${resistance?.toLocaleString() ?? "없음 (신고가 영역)"}`,
    });
  }

  // 쌍봉 / 쌍바닥
  if (pivHighs.length >= 2) {
    const [h1, h2] = pivHighs.slice(-2);
    if (Math.abs(h1.price - h2.price) / h1.price < 0.02 && h2.index > last - 40) {
      const valley = Math.min(...lows.slice(h1.index, h2.index + 1));
      if (c0 < valley) posChecks.push({ name: "패턴", dir: -1, detail: `쌍봉(Double Top) 완성 — 넥라인(${valley.toLocaleString()}) 이탈` });
    }
  }
  if (pivLows.length >= 2) {
    const [l1, l2] = pivLows.slice(-2);
    if (Math.abs(l1.price - l2.price) / l1.price < 0.02 && l2.index > last - 40) {
      const peak = Math.max(...highs.slice(l1.index, l2.index + 1));
      if (c0 > peak) posChecks.push({ name: "패턴", dir: 1, detail: `쌍바닥(Double Bottom) 완성 — 넥라인(${peak.toLocaleString()}) 돌파` });
    }
  }

  // 볼린저밴드
  const bb = bollinger(closes);
  if (bb.upper[last] !== null) {
    if (c0 > bb.upper[last]!) posChecks.push({ name: "볼린저", dir: -1, detail: "상단 밴드 이탈 — 단기 과열" });
    else if (c0 < bb.lower[last]!) posChecks.push({ name: "볼린저", dir: 1, detail: "하단 밴드 이탈 — 단기 과매도" });
    else posChecks.push({ name: "볼린저", dir: 0, detail: "밴드 내 정상 범위" });
  }

  // 피보나치 되돌림 (최근 250봉 주요 스윙)
  {
    const from = Math.max(0, last - 250);
    let ih = from;
    let il = from;
    for (let i = from; i <= last; i++) {
      if (highs[i] > highs[ih]) ih = i;
      if (lows[i] < lows[il]) il = i;
    }
    const hi = highs[ih];
    const lo = lows[il];
    if (hi > lo) {
      const up = ih > il; // 저점 → 고점 스윙이면 되돌림은 지지 후보
      const ratios = [0.236, 0.382, 0.5, 0.618, 0.786];
      const levels = ratios.map((rt) => ({ ratio: rt, price: up ? hi - rt * (hi - lo) : lo + rt * (hi - lo) }));
      const near = levels.find((lv) => Math.abs(c0 - lv.price) / c0 < 0.015);
      posChecks.push({
        name: "피보나치",
        dir: 0,
        detail: near
          ? `${(near.ratio * 100).toFixed(1)}% 되돌림(${Math.round(near.price).toLocaleString()}) 부근 — ${up ? "지지" : "저항"} 주시`
          : `주요 레벨: ${levels.map((lv) => `${(lv.ratio * 100).toFixed(1)}% ${Math.round(lv.price).toLocaleString()}`).join(" · ")}`,
      });
    }
  }

  // ── 그룹 5: 캔들 ──
  const candleChecks: SignalCheck[] = [];
  if (candles.length >= 12) {
    const t = candles[last];
    const p = candles[last - 1];
    const body = Math.abs(t.close - t.open);
    const range = t.high - t.low;
    const lowerShadow = Math.min(t.open, t.close) - t.low;
    const upperShadow = t.high - Math.max(t.open, t.close);
    const recentUp = c0 > closes[last - 10];
    const pBody = Math.abs(p.close - p.open);

    if (
      pBody > 0 &&
      body > pBody &&
      Math.max(t.open, t.close) >= Math.max(p.open, p.close) &&
      Math.min(t.open, t.close) <= Math.min(p.open, p.close) &&
      (t.close > t.open) !== (p.close > p.open)
    ) {
      const bull = t.close > t.open;
      candleChecks.push({
        name: "캔들",
        dir: bull ? 1 : -1,
        detail: bull ? "상승 장악형 — 강한 매수 전환 신호" : "하락 장악형 — 강한 매도 전환 신호",
      });
    } else if (range > 0 && body <= range * 0.1) {
      candleChecks.push({ name: "캔들", dir: 0, detail: "도지 — 매수·매도 균형, 방향 전환 주시" });
    } else if (range > 0 && lowerShadow >= body * 2 && upperShadow <= body * 0.5) {
      candleChecks.push(
        recentUp
          ? { name: "캔들", dir: -1, detail: "교수형(Hanging Man) — 상승 후 출현, 하락 전환 경계" }
          : { name: "캔들", dir: 1, detail: "망치형(Hammer) — 하락 후 출현, 반등 가능성" }
      );
    } else {
      candleChecks.push({
        name: "캔들",
        dir: 0,
        detail: t.close >= t.open ? "양봉 — 특이 패턴 없음" : "음봉 — 특이 패턴 없음",
      });
    }
  }

  // ── 종합 판정 ──
  const groups: CheckGroup[] = [
    { name: "추세", checks: trendChecks },
    { name: "모멘텀", checks: momChecks },
    { name: "수급", checks: volChecks },
    { name: "가격 위치", checks: posChecks },
    { name: "캔들", checks: candleChecks },
  ];
  const score = groups.flatMap((g) => g.checks).reduce((a, c) => a + c.dir, 0);
  // 약한 추세(ADX<20)에서는 추세 신호 신뢰가 낮으므로 판정 문턱을 높인다
  const threshold = adxNow !== null && adxNow < 20 ? 4 : 3;
  const verdict = score >= threshold ? "매수 우위" : score <= -threshold ? "매도 우위" : "중립";

  // 국면별 전략 제안
  let strategy: string;
  if (trendDir > 0) {
    strategy =
      score >= 0
        ? "추세추종 국면 — 눌림목(20일선·지지선 부근) 분할 매수 관점. 손절은 지지 이탈."
        : "상승추세이나 단기 신호 혼조 — 신규 진입은 조정 후 지지 확인까지 대기.";
  } else if (trendDir < 0) {
    strategy = "하락추세 — 역추세 매매 지양, 현금 비중 확보. 쌍바닥·과매도 반전 신호 확인 전 관망.";
  } else {
    strategy = "횡보 국면 — 지지 부근 매수·저항 부근 매도(박스권 매매), 거래량 동반 돌파 시 추세 전환 대응.";
  }

  // ── 매수 플랜 (눌림목·박스 하단 분할 매수 + 손절선) ──
  const atrNow = atr(highs, lows, closes)[last];
  let buyPlan: BuyPlan;
  const ma20v = ma20[last];
  const ma60v = ma60[last];
  const swingLow20 = Math.min(...lows.slice(-20));

  if (trendDir < 0) {
    buyPlan = {
      stance: "신규 매수 비추천",
      entries: [],
      stop: null,
      rationale:
        "하락추세 — 고점과 저점이 함께 낮아지는 중입니다. 쌍바닥, 골든크로스, 거래량 동반 반등 같은 바닥 신호가 확인될 때까지 관망하세요.",
    };
  } else if (trendDir > 0 && ma20v !== null && ma60v !== null) {
    // 상승추세 → 눌림목 분할 매수
    // 2차 후보는 현재가에서 너무 먼 레벨(15% 초과)을 제외해 실행 가능한 값만 쓴다
    const pickBelow = (ceil: number) => {
      const cands = [ma60v, support].filter(
        (v): v is number => v !== null && v < ceil * 0.99 && v > ceil * 0.85
      );
      return cands.length ? Math.max(...cands) : null;
    };

    if (c0 > ma20v * 1.01) {
      // 아직 눌림이 오지 않음 → 20일선까지 조정 대기
      const e1 = Math.round(ma20v);
      const e2 = Math.round(pickBelow(ma20v) ?? ma20v * 0.95);
      const stop = Math.round(Math.min(e2, swingLow20) * 0.97);
      buyPlan = {
        stance: "조정 대기",
        entries: [
          { label: "1차 매수 — 20일선 눌림", price: e1 },
          { label: "2차 매수 — 지지·60일선", price: e2 },
        ],
        stop,
        rationale: `상승추세 진행 중이지만 현재가가 매수 범위보다 높습니다. ${e1.toLocaleString()}원 부근까지 눌림이 오면 분할 매수를 시작하세요. 추격 매수는 비추천.`,
      };
    } else {
      // 이미 조정(눌림) 진행 중 → 현재가부터 분할
      const e1 = Math.round(c0);
      const e2 = Math.round(pickBelow(c0) ?? (atrNow !== null ? c0 - atrNow : c0 * 0.95));
      const stop = Math.round(Math.min(e2, swingLow20) * 0.97);
      buyPlan = {
        stance: "지금 매수 범위 (눌림목 진행 중)",
        entries: [
          { label: "1차 매수 — 현재가 부근", price: e1 },
          { label: "2차 매수 — 한 단계 아래", price: e2 },
        ],
        stop,
        rationale:
          "상승추세가 유지되는 가운데 조정 구간입니다. 한 번에 사지 말고 1차·2차로 나눠 매수하세요. 손절선은 2차 매수가와 최근 20일 저점 아래 3% — 여기가 깨지면 조정이 아니라 추세 전환일 가능성이 커집니다.",
      };
    }
  } else if (support !== null && resistance !== null && resistance > support) {
    // 횡보 → 박스 하단 분할 매수
    const hi = Math.round(support + (resistance - support) * 0.3);
    const stop = Math.round(support * 0.97);
    buyPlan = {
      stance: c0 <= hi ? "지금 매수 범위 (박스 하단)" : "박스 하단 대기",
      entries: [
        { label: "매수 범위 상단 — 박스 하단 1/3", price: hi },
        { label: "매수 범위 하단 — 지지선", price: support },
      ],
      stop,
      rationale: `횡보 박스권(${support.toLocaleString()} ~ ${resistance.toLocaleString()}원)입니다. 하단에서 나눠 사서 길게 보유하는 관점 — 지지선이 3% 이상 깨지면(손절선) 박스 이탈로 보고 정리하고, 거래량을 동반해 상단을 돌파하면 상승추세 전환으로 보유를 이어가세요.`,
    };
  } else {
    buyPlan = {
      stance: "판단 보류",
      entries: [],
      stop: null,
      rationale: "지지·저항을 산출할 수 없습니다 (데이터 부족 또는 신고가·신저가 영역).",
    };
  }

  return {
    verdict,
    score,
    trendState,
    strategy,
    groups,
    levels: { support, resistance },
    risk: {
      atrValue: atrNow,
      stopAtr: atrNow !== null ? c0 - 2 * atrNow : null,
      stopSupport: support,
    },
    buyPlan,
  };
}

// ── 보유 포지션 개인화 평가 ────────────────────────────────
// analyze() 결과에 사용자의 실제 진입가를 얹어 보유자 관점의 손절·대응을 판단한다.
// analyze()와 마찬가지로 순수 함수 — 서버(briefing)/클라이언트(page) 공용.

export type PositionEval = {
  pnlPct: number; // 진입가 대비 수익률 %
  pnlAmount: number; // 평가손익 원 = (현재가 - 진입가) × 수량
  stopFixed: number; // 고정 손절: 진입가 -8%
  stopTechnical: number | null; // 기술적 손절 (매수플랜 손절 → ATR/지지 손절 순)
  stopFinal: number; // 권고 손절 = 둘 중 높은 쪽 (손실을 짧게 끊는 쪽)
  stopBreached: boolean; // 현재가가 권고 손절선 이하
  action: "손절 검토" | "부분 익절 검토" | "보유 유지" | "추가 매수 검토(물타기)" | "반등 시 축소";
  rationale: string;
};

export function evaluatePosition(
  report: AnalysisReport,
  currentPrice: number,
  pos: { entryPrice: number; quantity: number }
): PositionEval {
  const pnlPct = ((currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
  const pnlAmount = Math.round((currentPrice - pos.entryPrice) * pos.quantity);

  const stopFixed = Math.round(pos.entryPrice * 0.92);
  const techCands = [report.risk.stopAtr, report.risk.stopSupport].filter(
    (v): v is number => v !== null
  );
  const stopTechnical =
    report.buyPlan.stop ?? (techCands.length ? Math.round(Math.max(...techCands)) : null);
  const stopFinal = Math.max(stopFixed, stopTechnical ?? -Infinity);
  const stopBreached = currentPrice <= stopFinal;

  const uptrend = report.trendState.includes("상승추세");
  const downtrend = report.trendState.includes("하락추세");
  const p = pnlPct;

  let action: PositionEval["action"];
  let rationale: string;
  if (stopBreached) {
    action = "손절 검토";
    rationale = `현재가가 권고 손절선(${stopFinal.toLocaleString()}원) 아래입니다. 원칙대로라면 정리 구간 — 반등 기대로 보유를 늘리지 마세요.`;
  } else if (p >= 20 && report.verdict === "매도 우위") {
    action = "부분 익절 검토";
    rationale = `수익 ${p.toFixed(1)}% 구간에서 매도 신호가 우세합니다. 절반 익절로 이익을 확정하고, 나머지는 손절선을 진입가 위로 올려 대응하세요.`;
  } else if (p >= 10 && downtrend) {
    action = "부분 익절 검토";
    rationale = `수익 ${p.toFixed(1)}% 상태에서 추세가 하락으로 꺾였습니다. 일부 익절로 수익을 지키는 관점이 유리합니다.`;
  } else if (p < 0 && downtrend) {
    action = "반등 시 축소";
    rationale = "하락추세에서의 물타기는 금지입니다. 반등이 나오면 비중을 줄이고, 권고 손절선 이탈 시 원칙대로 정리하세요.";
  } else if (p <= -3 && report.verdict === "매수 우위" && report.buyPlan.entries.length > 0) {
    action = "추가 매수 검토(물타기)";
    const lv = report.buyPlan.entries.map((e) => `${e.label} ${e.price.toLocaleString()}원`).join(" · ");
    rationale = `손실 중이지만 추세와 매수 신호가 살아 있습니다. 추가 매수는 터미널 매수 계획 레벨(${lv}) 안에서만 제한적으로 — 권고 손절선이 깨지면 물타기가 아니라 정리입니다.`;
  } else {
    action = "보유 유지";
    const room = ((stopFinal - currentPrice) / currentPrice) * 100;
    rationale = `현재 판정은 "${report.verdict}"이고 권고 손절선까지 ${Math.abs(room).toFixed(1)}% 여유가 있습니다. 손절선을 지키는 전제로 보유를 유지하세요.`;
  }

  return { pnlPct, pnlAmount, stopFixed, stopTechnical, stopFinal, stopBreached, action, rationale };
}
