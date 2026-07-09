// 신호 룰 백테스트 — 실행: npx tsx scripts/backtest.ts (dev 서버 필요)
import { analyze } from "../lib/indicators";
import type { Candle } from "../lib/kis";

const STOCKS: Record<string, string> = {
  "005930": "삼성전자",
  "000660": "SK하이닉스",
  "035420": "NAVER",
  "005380": "현대차",
  "035720": "카카오",
};

const WARMUP = 160; // MA120·ADX·피벗 워밍업
const BUY_COST = 0.0005; // 매수 수수료 0.05%
const SELL_COST = 0.0025; // 매도 수수료 + 거래세 0.25%

type Trade = { ret: number; days: number };

type Result = {
  trades: Trade[];
  equity: number;
  mdd: number;
};

function runStrategy(
  candles: Candle[],
  reports: ReturnType<typeof analyze>[],
  enter: (r: ReturnType<typeof analyze>) => boolean,
  exit: (r: ReturnType<typeof analyze>) => boolean
): Result {
  let pos: { entry: number; stop: number; entryIdx: number } | null = null;
  const trades: Trade[] = [];
  let equity = 1;
  let peak = 1;
  let mdd = 0;

  for (let i = 0; i < reports.length; i++) {
    const bar = WARMUP + i; // reports[i]는 candles[0..bar] 기준
    if (bar + 1 >= candles.length) break;
    const r = reports[i];
    const nextOpen = candles[bar + 1].open;

    if (!pos && enter(r)) {
      pos = {
        entry: nextOpen * (1 + BUY_COST),
        stop: r.risk.stopAtr ?? nextOpen * 0.92,
        entryIdx: bar + 1,
      };
    } else if (pos && (exit(r) || candles[bar].close < pos.stop)) {
      const exitPrice = nextOpen * (1 - SELL_COST);
      const ret = exitPrice / pos.entry - 1;
      trades.push({ ret, days: bar + 1 - pos.entryIdx });
      equity *= 1 + ret;
      peak = Math.max(peak, equity);
      mdd = Math.max(mdd, (peak - equity) / peak);
      pos = null;
    }
  }

  // 미청산 포지션은 마지막 종가로 정리
  if (pos) {
    const lastClose = candles[candles.length - 1].close * (1 - SELL_COST);
    const ret = lastClose / pos.entry - 1;
    trades.push({ ret, days: candles.length - 1 - pos.entryIdx });
    equity *= 1 + ret;
    peak = Math.max(peak, equity);
    mdd = Math.max(mdd, (peak - equity) / peak);
  }

  return { trades, equity, mdd };
}

function fmt(r: Result): string {
  const n = r.trades.length;
  if (n === 0) return "거래 0건";
  const wins = r.trades.filter((t) => t.ret > 0).length;
  const avg = (r.trades.reduce((a, t) => a + t.ret, 0) / n) * 100;
  const avgDays = r.trades.reduce((a, t) => a + t.days, 0) / n;
  return `${n}건 · 승률 ${((wins / n) * 100).toFixed(0)}% · 평균 ${avg >= 0 ? "+" : ""}${avg.toFixed(2)}%/건 · 평균보유 ${avgDays.toFixed(0)}일 · 누적 ${((r.equity - 1) * 100).toFixed(1)}% · MDD ${(r.mdd * 100).toFixed(1)}%`;
}

async function main() {
  let sumStrict = 0;
  let sumLoose = 0;
  let sumBh = 0;
  let count = 0;

  for (const [code, name] of Object.entries(STOCKS)) {
    const res = await fetch(`http://localhost:3000/api/candles/${code}`);
    const data = await res.json();
    if (data.error) {
      console.log(`${name}: 데이터 오류 — ${data.error}`);
      continue;
    }
    const candles: Candle[] = data.candles;
    if (candles.length < WARMUP + 60) {
      console.log(`${name}: 데이터 부족 (${candles.length}봉)`);
      continue;
    }

    // 각 시점 리포트를 한 번만 계산해서 두 전략이 공유
    const reports: ReturnType<typeof analyze>[] = [];
    for (let bar = WARMUP; bar < candles.length; bar++) {
      reports.push(analyze(candles.slice(0, bar + 1)));
    }

    const strict = runStrategy(
      candles,
      reports,
      (r) => r.verdict === "매수 우위",
      (r) => r.verdict === "매도 우위"
    );
    const loose = runStrategy(
      candles,
      reports,
      (r) => r.score >= 2,
      (r) => r.score <= -2
    );
    const bh =
      candles[candles.length - 1].close / candles[WARMUP + 1].open - 1 - BUY_COST - SELL_COST;

    console.log(`\n■ ${name} (${code}) — ${candles[WARMUP + 1].time} ~ ${candles[candles.length - 1].time}`);
    console.log(`  기본(판정 기반):   ${fmt(strict)}`);
    console.log(`  공격(점수 ±2):     ${fmt(loose)}`);
    console.log(`  단순 보유:         ${(bh * 100).toFixed(1)}%`);

    sumStrict += strict.equity - 1;
    sumLoose += loose.equity - 1;
    sumBh += bh;
    count++;
  }

  if (count > 0) {
    console.log(`\n━━ 평균 (${count}종목 동일비중) ━━`);
    console.log(`  기본 전략: ${((sumStrict / count) * 100).toFixed(1)}%`);
    console.log(`  공격 전략: ${((sumLoose / count) * 100).toFixed(1)}%`);
    console.log(`  단순 보유: ${((sumBh / count) * 100).toFixed(1)}%`);
  }
}

main();
