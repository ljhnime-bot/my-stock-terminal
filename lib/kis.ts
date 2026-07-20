import fs from "fs/promises";
import path from "path";

const BASE = process.env.KIS_BASE_URL || "https://openapi.koreainvestment.com:9443";
const CACHE_DIR = path.join(process.cwd(), ".cache");
const TOKEN_FILE = path.join(CACHE_DIR, "kis-token.json");

// KIS는 토큰 발급을 1분당 1회로 제한하므로 파일로 캐시해서 재사용한다
async function getToken(): Promise<string> {
  try {
    const cached = JSON.parse(await fs.readFile(TOKEN_FILE, "utf8"));
    if (cached.expiresAt > Date.now() + 60_000) return cached.token;
  } catch {}

  const res = await fetch(`${BASE}/oauth2/tokenP`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      appkey: process.env.KIS_APP_KEY,
      appsecret: process.env.KIS_APP_SECRET,
    }),
  });
  const data = await res.json();
  if (!data.access_token) {
    throw new Error(`KIS 토큰 발급 실패: ${data.error_description ?? JSON.stringify(data)}`);
  }
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(
    TOKEN_FILE,
    JSON.stringify({
      token: data.access_token,
      expiresAt: Date.now() + (Number(data.expires_in) - 3600) * 1000,
    })
  );
  return data.access_token;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// KIS 초당 호출 한도 대응: 모든 호출을 직렬화하고 호출 간 간격을 둔다
let kisQueue: Promise<unknown> = Promise.resolve();

function kisGet(pathname: string, trId: string, params: Record<string, string>) {
  const run = kisQueue.then(async () => {
    for (let attempt = 0; ; attempt++) {
      const token = await getToken();
      const res = await fetch(`${BASE}${pathname}?${new URLSearchParams(params)}`, {
        headers: {
          authorization: `Bearer ${token}`,
          appkey: process.env.KIS_APP_KEY!,
          appsecret: process.env.KIS_APP_SECRET!,
          tr_id: trId,
          custtype: "P",
        },
        cache: "no-store",
      });
      const data = await res.json();
      await sleep(300);
      if (data.rt_cd === "0") return data;
      if (attempt < 2 && String(data.msg1).includes("초당")) {
        await sleep(1000);
        continue;
      }
      throw new Error(`KIS 조회 실패: ${data.msg1 ?? data.msg_cd}`);
    }
  });
  kisQueue = run.catch(() => {});
  return run;
}

export type Candle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type Quote = {
  name: string;
  price: number;
  change: number;
  changePct: number;
  volume: number;
};

export type PriceDetail = {
  marketCap: number; // 억원
  per: number;
  pbr: number;
  eps: number;
  bps: number;
  w52High: number;
  w52Low: number;
  foreignRate: number; // 외국인 소진율 %
};

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

// 일봉 차트 (약 2년치) + 현재가 요약 — 호출당 최대 100건이라 기간을 나눠 조회
export async function getChartData(code: string): Promise<{ quote: Quote; candles: Candle[] }> {
  const windows: [string, string][] = [];
  let end = new Date();
  for (let i = 0; i < 6; i++) {
    const start = new Date(end.getTime() - 129 * 86_400_000);
    windows.push([ymd(start), ymd(end)]);
    end = new Date(start.getTime() - 86_400_000);
  }

  const results = await Promise.all(
    windows.map(([d1, d2]) =>
      kisGet("/uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice", "FHKST03010100", {
        FID_COND_MRKT_DIV_CODE: "J",
        FID_INPUT_ISCD: code,
        FID_INPUT_DATE_1: d1,
        FID_INPUT_DATE_2: d2,
        FID_PERIOD_DIV_CODE: "D",
        FID_ORG_ADJ_PRC: "0",
      })
    )
  );

  const q = results[0].output1;
  // prdy_vrss_sign: 1 상한, 2 상승, 3 보합, 4 하한, 5 하락
  const sign = q.prdy_vrss_sign === "4" || q.prdy_vrss_sign === "5" ? -1 : 1;
  const quote: Quote = {
    name: q.hts_kor_isnm,
    price: Number(q.stck_prpr),
    change: sign * Math.abs(Number(q.prdy_vrss)),
    changePct: sign * Math.abs(Number(q.prdy_ctrt)),
    volume: Number(q.acml_vol),
  };

  const seen = new Set<string>();
  const candles: Candle[] = [];
  for (const r of results.flatMap((res) => res.output2 as Record<string, string>[])) {
    if (!r.stck_bsop_date || seen.has(r.stck_bsop_date)) continue;
    seen.add(r.stck_bsop_date);
    candles.push({
      time: `${r.stck_bsop_date.slice(0, 4)}-${r.stck_bsop_date.slice(4, 6)}-${r.stck_bsop_date.slice(6)}`,
      open: Number(r.stck_oprc),
      high: Number(r.stck_hgpr),
      low: Number(r.stck_lwpr),
      close: Number(r.stck_clpr),
      volume: Number(r.acml_vol),
    });
  }
  candles.sort((a, b) => (a.time < b.time ? -1 : 1));

  return { quote, candles };
}

// 대표 시장명 (KOSPI/KOSDAQ 등) — 야후 파이낸스 티커 접미사 판별용
export async function getMarketName(code: string): Promise<string> {
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/inquire-price", "FHKST01010100", {
    FID_COND_MRKT_DIV_CODE: "J",
    FID_INPUT_ISCD: code,
  });
  return data.output.rprs_mrkt_kor_name ?? "";
}

// 워치리스트용 경량 시세 (현재가/등락)
export async function getQuote(code: string): Promise<{ price: number; change: number; changePct: number }> {
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/inquire-price", "FHKST01010100", {
    FID_COND_MRKT_DIV_CODE: "J",
    FID_INPUT_ISCD: code,
  });
  const o = data.output;
  const sign = o.prdy_vrss_sign === "4" || o.prdy_vrss_sign === "5" ? -1 : 1;
  return {
    price: Number(o.stck_prpr),
    change: sign * Math.abs(Number(o.prdy_vrss)),
    changePct: sign * Math.abs(Number(o.prdy_ctrt)),
  };
}

export type IndexQuote = {
  value: number;
  change: number;
  changePct: number;
  volume: number; // 천주
  amount: number; // 백만원
};

// 국내업종 현재지수 — indexCode: "0001" KOSPI, "1001" KOSDAQ
export async function getIndexQuote(indexCode: string): Promise<IndexQuote> {
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/inquire-index-price", "FHPUP02100000", {
    FID_COND_MRKT_DIV_CODE: "U",
    FID_INPUT_ISCD: indexCode,
  });
  const o = data.output;
  const sign = o.prdy_vrss_sign === "4" || o.prdy_vrss_sign === "5" ? -1 : 1;
  return {
    value: Number(o.bstp_nmix_prpr),
    change: sign * Math.abs(Number(o.bstp_nmix_prdy_vrss)),
    changePct: sign * Math.abs(Number(o.bstp_nmix_prdy_ctrt)),
    volume: Number(o.acml_vol),
    amount: Number(o.acml_tr_pbmn),
  };
}

export type MarketFlowDaily = {
  date: string; // YYYYMMDD
  foreign: number; // 순매수 거래대금 (억원)
  institution: number;
  individual: number;
};

// 시장별 투자자매매동향(일별) — indexCode: "0001" KOSPI, "1001" KOSDAQ
export async function getMarketInvestorFlow(indexCode: string): Promise<MarketFlowDaily[]> {
  const today = ymd(new Date());
  const data = await kisGet(
    "/uapi/domestic-stock/v1/quotations/inquire-investor-daily-by-market",
    "FHPTJ04040000",
    {
      FID_COND_MRKT_DIV_CODE: "U",
      FID_INPUT_ISCD: indexCode,
      FID_INPUT_DATE_1: today,
      FID_INPUT_ISCD_1: indexCode === "1001" ? "KSQ" : "KSP",
      FID_INPUT_DATE_2: today,
      FID_INPUT_ISCD_2: indexCode,
    }
  );
  // *_ntby_tr_pbmn 단위는 백만원 → 억원으로 환산
  return (data.output as Record<string, string>[]).slice(0, 10).map((r) => ({
    date: r.stck_bsop_date,
    foreign: Math.round(Number(r.frgn_ntby_tr_pbmn) / 100),
    institution: Math.round(Number(r.orgn_ntby_tr_pbmn) / 100),
    individual: Math.round(Number(r.prsn_ntby_tr_pbmn) / 100),
  }));
}

export type RankedStock = {
  code: string;
  name: string;
  price: number;
  changePct: number;
  volume: number;
};

// 거래량순위 (ETF/ETN 제외)
export async function getVolumeRank(): Promise<RankedStock[]> {
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/volume-rank", "FHPST01710000", {
    FID_COND_MRKT_DIV_CODE: "J",
    FID_COND_SCR_DIV_CODE: "20171",
    FID_INPUT_ISCD: "0000",
    FID_DIV_CLS_CODE: "0",
    FID_BLNG_CLS_CODE: "0",
    FID_TRGT_CLS_CODE: "111111111",
    FID_TRGT_EXLS_CLS_CODE: "0000001100", // ETF, ETN 제외
    FID_INPUT_PRICE_1: "",
    FID_INPUT_PRICE_2: "",
    FID_VOL_CNT: "",
    FID_INPUT_DATE_1: "",
  });
  return (data.output as Record<string, string>[]).map((r) => ({
    code: r.mksc_shrn_iscd,
    name: r.hts_kor_isnm,
    price: Number(r.stck_prpr),
    changePct: Number(r.prdy_ctrt),
    volume: Number(r.acml_vol),
  }));
}

// 등락률 순위 — 실전투자 전용 (모의투자 미지원)
export async function getFluctuationRank(dir: "up" | "down"): Promise<RankedStock[]> {
  const data = await kisGet("/uapi/domestic-stock/v1/ranking/fluctuation", "FHPST01700000", {
    FID_RSFL_RATE2: "",
    FID_COND_MRKT_DIV_CODE: "J",
    FID_COND_SCR_DIV_CODE: "20170",
    FID_INPUT_ISCD: "0000",
    FID_RANK_SORT_CLS_CODE: dir === "up" ? "0" : "1",
    FID_INPUT_CNT_1: "0",
    FID_PRC_CLS_CODE: "0",
    FID_INPUT_PRICE_1: "",
    FID_INPUT_PRICE_2: "",
    FID_VOL_CNT: "",
    FID_TRGT_CLS_CODE: "0",
    FID_TRGT_EXLS_CLS_CODE: "0",
    FID_DIV_CLS_CODE: "0",
    FID_RSFL_RATE1: "",
  });
  // 장 마감 후 시세 갱신으로 API 순위와 현재 등락률이 어긋날 수 있어 재정렬
  return (data.output as Record<string, string>[])
    .map((r) => ({
      code: r.stck_shrn_iscd,
      name: r.hts_kor_isnm,
      price: Number(r.stck_prpr),
      changePct: Number(r.prdy_ctrt),
      volume: Number(r.acml_vol),
    }))
    .sort((a, b) => (dir === "up" ? b.changePct - a.changePct : a.changePct - b.changePct));
}

export type InvestorDaily = {
  date: string; // YYYYMMDD
  foreign: number; // 순매수 수량 (주)
  institution: number;
  individual: number;
};

// 종목별 투자자 매매동향 (일별, 약 30영업일 — 당일분은 장 종료 후 제공)
export async function getInvestorTrend(code: string): Promise<InvestorDaily[]> {
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/inquire-investor", "FHKST01010900", {
    FID_COND_MRKT_DIV_CODE: "J",
    FID_INPUT_ISCD: code,
  });
  return (data.output as Record<string, string>[]).map((r) => ({
    date: r.stck_bsop_date,
    foreign: Number(r.frgn_ntby_qty),
    institution: Number(r.orgn_ntby_qty),
    individual: Number(r.prsn_ntby_qty),
  }));
}

export type CreditDaily = {
  date: string; // 매매일 (YYYYMMDD)
  balance: number; // 융자잔고 수량 (주)
  ratio: number; // 잔고비율 (%)
};

// 신용잔고 일별추이 (약 30영업일)
export async function getCreditTrend(code: string): Promise<CreditDaily[]> {
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/daily-credit-balance", "FHPST04760000", {
    FID_COND_MRKT_DIV_CODE: "J",
    FID_COND_SCR_DIV_CODE: "20476",
    FID_INPUT_ISCD: code,
    FID_INPUT_DATE_1: ymd(new Date()),
  });
  return (data.output as Record<string, string>[]).map((r) => ({
    date: r.deal_date,
    balance: Number(r.whol_loan_rmnd_stcn),
    ratio: Number(r.whol_loan_rmnd_rate),
  }));
}

export type ShortDaily = {
  date: string; // YYYYMMDD
  volume: number; // 공매도 체결수량 (주)
  ratio: number; // 거래량 대비 비중 (%)
};

// 공매도 일별추이
export async function getShortSaleTrend(code: string): Promise<ShortDaily[]> {
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/daily-short-sale", "FHPST04830000", {
    FID_COND_MRKT_DIV_CODE: "J",
    FID_INPUT_ISCD: code,
    FID_INPUT_DATE_1: "",
    FID_INPUT_DATE_2: "",
  });
  return (data.output2 as Record<string, string>[]).map((r) => ({
    date: r.stck_bsop_date,
    volume: Number(r.ssts_cntg_qty),
    ratio: Number(r.ssts_vol_rlim),
  }));
}

export type InvestOpinion = {
  date: string; // YYYYMMDD
  broker: string;
  opinion: string; // 매수/BUY/중립 등 증권사 표기 그대로
  prevOpinion: string;
  targetPrice: number;
  gapPct: number; // 목표가 대비 전일종가 괴리율 (%)
};

// 종목 투자의견 — 증권사별 목표주가 (최근 1년)
export async function getInvestOpinions(code: string): Promise<InvestOpinion[]> {
  const end = new Date();
  const start = new Date(end.getTime() - 365 * 86_400_000);
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/invest-opinion", "FHKST663300C0", {
    FID_COND_MRKT_DIV_CODE: "J",
    FID_COND_SCR_DIV_CODE: "16633",
    FID_INPUT_ISCD: code,
    FID_INPUT_DATE_1: ymd(start),
    FID_INPUT_DATE_2: ymd(end),
  });
  return (data.output as Record<string, string>[]).map((r) => ({
    date: r.stck_bsop_date,
    broker: r.mbcr_name,
    opinion: r.invt_opnn,
    prevOpinion: r.rgbf_invt_opnn,
    targetPrice: Number(r.hts_goal_prc),
    gapPct: Number(r.nday_dprt),
  }));
}

export type TodaySnapshot = {
  market: string; // 대표 시장명 (KOSPI/KOSDAQ)
  sector: string; // 업종명
  price: number;
  change: number;
  changePct: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  volumeRatePct: number; // 전일 대비 거래량 비율 (%)
};

// 당일 스냅샷 (시가/고저/현재가/거래량) — 등락 원인 분석용
export async function getTodaySnapshot(code: string): Promise<TodaySnapshot> {
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/inquire-price", "FHKST01010100", {
    FID_COND_MRKT_DIV_CODE: "J",
    FID_INPUT_ISCD: code,
  });
  const o = data.output;
  const sign = o.prdy_vrss_sign === "4" || o.prdy_vrss_sign === "5" ? -1 : 1;
  return {
    market: o.rprs_mrkt_kor_name ?? "",
    sector: o.bstp_kor_isnm ?? "",
    price: Number(o.stck_prpr),
    change: sign * Math.abs(Number(o.prdy_vrss)),
    changePct: sign * Math.abs(Number(o.prdy_ctrt)),
    open: Number(o.stck_oprc),
    high: Number(o.stck_hgpr),
    low: Number(o.stck_lwpr),
    volume: Number(o.acml_vol),
    volumeRatePct: Number(o.prdy_vrss_vol_rate),
  };
}

export type MinuteCandle = {
  time: string; // HH:MM
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

// 당일 분봉 — 호출당 최근 30건 (기준시각 이전) 제한, 오래된 것부터 반환
export async function getMinuteCandles(code: string): Promise<MinuteCandle[]> {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  let hhmmss = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  if (hhmmss > "153000") hhmmss = "153000"; // 장 마감 후엔 마감 시각 기준
  const data = await kisGet(
    "/uapi/domestic-stock/v1/quotations/inquire-time-itemchartprice",
    "FHKST03010200",
    {
      FID_ETC_CLS_CODE: "",
      FID_COND_MRKT_DIV_CODE: "J",
      FID_INPUT_ISCD: code,
      FID_INPUT_HOUR_1: hhmmss,
      FID_PW_DATA_INCU_YN: "Y",
    }
  );
  return (data.output2 as Record<string, string>[])
    .filter((r) => r.stck_cntg_hour)
    .map((r) => ({
      time: `${r.stck_cntg_hour.slice(0, 2)}:${r.stck_cntg_hour.slice(2, 4)}`,
      open: Number(r.stck_oprc),
      high: Number(r.stck_hgpr),
      low: Number(r.stck_lwpr),
      close: Number(r.stck_prpr),
      volume: Number(r.cntg_vol),
    }))
    .reverse();
}

// 현재가 상세 (시총, PER/PBR/EPS/BPS, 52주 고저, 외국인 소진율)
export async function getPriceDetail(code: string): Promise<PriceDetail> {
  const data = await kisGet("/uapi/domestic-stock/v1/quotations/inquire-price", "FHKST01010100", {
    FID_COND_MRKT_DIV_CODE: "J",
    FID_INPUT_ISCD: code,
  });
  const o = data.output;
  return {
    marketCap: Number(o.hts_avls),
    per: Number(o.per),
    pbr: Number(o.pbr),
    eps: Number(o.eps),
    bps: Number(o.bps),
    w52High: Number(o.w52_hgpr),
    w52Low: Number(o.w52_lwpr),
    foreignRate: Number(o.hts_frgn_ehrt),
  };
}
