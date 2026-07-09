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
