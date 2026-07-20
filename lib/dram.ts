// DRAM 현물가·수출단가 — 두 소스를 병행하고 한쪽이 죽어도 나머지로 동작한다.
//  1) DRAMeXchange 홈 스크랩: 당일 세션 현물가 (가장 신선)
//  2) moneyland.co.kr 집계 JSON: 일별 히스토리(2025-06~)·관세청 수출단가(계약 ASP 프록시, 2018~)·DXI
// 둘 다 비공식이라 형식이 바뀔 수 있음. 조회할 때마다 자체 히스토리도 축적한다 (moneyland 유실 대비).
import fs from "fs/promises";
import path from "path";
import { strip } from "./naver";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
const CACHE_DIR = path.join(process.cwd(), ".cache");
const DATA_FILE = path.join(CACHE_DIR, "dram-history.json");
const TTL = 3 * 3600_000; // 세션 간격이 수 시간이라 3시간이면 충분

export type DramItem = { name: string; avg: number; changePct: number };

export type DramData = {
  updatedAt: string; // 현물가 기준 시각 (소스 표기)
  date: string; // YYYY-MM-DD (히스토리 키)
  items: DramItem[];
  dxi: { value: number; changePct: number } | null; // 메모리 시장 종합지수
  customs: { month: string; dram: number; nand: number | null }[] | null; // 관세청 수출단가 ($천/kg, 월별)
  series: Record<string, { d: string[]; v: number[] }> | null; // 품목명 → 일별 현물가
  fetchedAt: number;
  days: { date: string; items: DramItem[] }[]; // 자체 축적분 (최신순)
};

// 메모리 가격에 노출된 종목 → 에이전트에게 전달할 노출도 설명
export const MEMORY_EXPOSED: Record<string, string> = {
  "000660": "SK하이닉스 — 메모리 매출 비중 ~95%로 범용 D램·NAND 가격에 민감. 단 HBM은 장기계약이라 현물가와 무관",
  "005930": "삼성전자 — 반도체(DS)가 이익의 큰 축이지만 세트·파운드리로 희석돼 현물가 민감도는 SK하이닉스보다 낮음",
};

const MONTHS: Record<string, string> = {
  Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
  Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
};

const isMainSku = (name: string) => /^DDR[45] /.test(name) && !/eTT/i.test(name);

// ── 소스 1: DRAMeXchange 홈 — 당일 세션 현물가 ─────────────────────────────
async function fetchDramExchange(): Promise<{ updatedAt: string; date: string; items: DramItem[] }> {
  const res = await fetch("https://www.dramexchange.com/", {
    headers: { "User-Agent": UA },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`DRAMeXchange 조회 실패 (HTTP ${res.status})`);
  const html = await res.text();

  const start = html.indexOf('id="tb_NationalDramSpotPrice"');
  if (start < 0) throw new Error("DRAMeXchange 페이지에서 현물가 표를 찾지 못했습니다 (형식 변경?)");
  const chunk = html.slice(start, html.indexOf("</tbody>", start));

  // 표 바로 위의 "Last Update: Jul.10 2026 11:00 (GMT+8)"
  const t = html.slice(0, start).match(/Last Update:?\s*([A-Za-z]{3})\.(\d{1,2}) (\d{4})\s+(\d{1,2}:\d{2})/);
  const updatedAt = t ? `${t[3]}-${MONTHS[t[1]] ?? "??"}-${t[2].padStart(2, "0")} ${t[4]} (GMT+8)` : "";

  const items: DramItem[] = [];
  for (const row of chunk.split("<tr>").slice(1)) {
    if (row.includes("tab_title")) continue; // 헤더 행
    const a = row.match(/<a [^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const name = strip(a[1]).replace(/\s+/g, " ").trim();
    // 주력 품목만: DDR4/DDR5 정규 등급 (eTT 같은 유틸리티 등급·DDR3 구형 제외)
    if (!isMainSku(name)) continue;
    const nums = [...row.matchAll(/<td class="tab_tr_gray">([\d.,]+)<\/td>/g)].map((m) =>
      Number(m[1].replace(/,/g, ""))
    );
    if (nums.length < 5) continue;
    const pct = row.match(/([\d.]+)\s*%/);
    const sign = row.includes("down.gif") ? -1 : row.includes("up.gif") ? 1 : 0;
    items.push({ name, avg: nums[4], changePct: sign * Number(pct?.[1] ?? 0) });
  }
  if (items.length === 0) throw new Error("DRAM 현물가 파싱 결과가 비어 있습니다 (형식 변경?)");
  return { updatedAt, date: updatedAt.slice(0, 10), items };
}

// ── 소스 2: moneyland 집계 JSON — 히스토리·수출단가·DXI ─────────────────────
type MoneylandEnrich = {
  asOf: string;
  items: DramItem[]; // 폴백용 (전일 기준)
  dxi: DramData["dxi"];
  customs: DramData["customs"];
  series: DramData["series"];
};

async function fetchMoneyland(): Promise<MoneylandEnrich> {
  const res = await fetch("https://moneyland.co.kr/moneyweb/api/dram_dashboard.json", {
    headers: { "User-Agent": UA, Referer: "https://moneyland.co.kr/moneyweb/dram.html" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`moneyland 조회 실패 (HTTP ${res.status})`);
  const d = await res.json();

  // spot: [id, 그룹명, [[품목명, 가격, 변동률, tid, 날짜], ...]]
  type SpotRow = [string, number, number | null, number, string];
  const dramGroup = (d.spot as [unknown, string, SpotRow[]][]).find((g) => g[1] === "DRAM");
  const rows = (dramGroup?.[2] ?? []).filter((r) => isMainSku(r[0]));
  const items = rows.map((r) => ({ name: r[0], avg: r[1], changePct: r[2] ?? 0 }));

  const series: DramData["series"] = {};
  for (const r of rows) {
    const s = d.series?.[String(r[3])];
    if (s?.d?.length) series[r[0]] = { d: s.d, v: s.v };
  }

  let customs: DramData["customs"] = null;
  if (d.customs?.dram?.m?.length) {
    const months: string[] = d.customs.dram.m.slice(-6);
    const dram: number[] = d.customs.dram.v.slice(-6);
    const nand: number[] | null = d.customs.nand?.v?.slice(-6) ?? null;
    customs = months.map((month, i) => ({ month, dram: dram[i], nand: nand?.[i] ?? null }));
  }

  return {
    asOf: d.as_of ?? "",
    items,
    dxi: d.dxi ? { value: d.dxi.value, changePct: d.dxi.chg } : null,
    customs,
    series: Object.keys(series).length > 0 ? series : null,
  };
}

async function readFileData(): Promise<DramData | null> {
  try {
    return JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
  } catch {
    return null;
  }
}

// 동시 호출(대시보드 + 에이전트)이 중복 스크랩하지 않도록 진행 중 요청을 공유
let inflight: Promise<DramData> | null = null;

export async function getDramSpot(): Promise<DramData> {
  const cached = await readFileData();
  if (cached && Date.now() - cached.fetchedAt < TTL) return cached;
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const [dxc, ml] = await Promise.allSettled([fetchDramExchange(), fetchMoneyland()]);
      if (dxc.status === "rejected" && ml.status === "rejected") {
        if (cached) return cached; // 둘 다 실패 시 오래된 캐시라도 반환
        throw new Error(`DRAM 소스 조회 실패: ${(dxc.reason as Error).message}`);
      }

      // 현물가는 당일 세션(DRAMeXchange) 우선, 실패 시 moneyland 전일 집계로 폴백
      const spot =
        dxc.status === "fulfilled"
          ? dxc.value
          : (() => {
              const m = ml as PromiseFulfilledResult<MoneylandEnrich>;
              return { updatedAt: `${m.value.asOf} (전일 집계)`, date: m.value.asOf, items: m.value.items };
            })();
      const enrich = ml.status === "fulfilled" ? ml.value : null;

      // 같은 날짜는 최신 세션으로 교체하며 자체 히스토리 축적 (최근 60일 보관)
      const days = (cached?.days ?? []).filter((d) => d.date !== spot.date);
      days.unshift({ date: spot.date, items: spot.items });

      const data: DramData = {
        ...spot,
        dxi: enrich?.dxi ?? null,
        customs: enrich?.customs ?? null,
        series: enrich?.series ?? null,
        fetchedAt: Date.now(),
        days: days.slice(0, 60),
      };
      await fs.mkdir(CACHE_DIR, { recursive: true });
      await fs.writeFile(DATA_FILE, JSON.stringify(data));
      return data;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

// 일별 시리즈에서 추세 계산: 연속 상승/하락 + 최근 1개월(20거래일) 변화율
function seriesTrend(v: number[]): string | null {
  if (v.length < 3) return null;
  const last = v.length - 1;
  const dir = Math.sign(v[last] - v[last - 1]);
  let n = 0;
  if (dir !== 0) {
    n = 1;
    while (last - n - 1 >= 0 && Math.sign(v[last - n] - v[last - n - 1]) === dir) n++;
  }
  const base = v[Math.max(0, v.length - 21)];
  const pct = base > 0 ? ((v[last] - base) / base) * 100 : 0;
  const parts: string[] = [];
  if (n >= 2) parts.push(`${n}거래일 연속 ${dir > 0 ? "상승" : "하락"}`);
  parts.push(`최근 1개월 ${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`);
  return parts.join(" · ");
}

// 자체 축적분 폴백용 추세 (moneyland 시리즈가 없을 때)
function consecutiveTrend(days: DramData["days"], name: string): string | null {
  const signs = days
    .map((d) => d.items.find((i) => i.name === name)?.changePct)
    .filter((v): v is number => v !== undefined && v !== 0)
    .map((v) => Math.sign(v));
  if (signs.length < 2 || signs[0] === 0) return null;
  let n = 1;
  while (n < signs.length && signs[n] === signs[0]) n++;
  if (n < 2) return null;
  return `${n}거래일 연속 ${signs[0] > 0 ? "상승" : "하락"}`;
}

// 에이전트 브리핑용 섹션 — 메모리 노출 종목이 아니면 null
export async function buildDramSection(code: string): Promise<string | null> {
  const exposure = MEMORY_EXPOSED[code];
  if (!exposure) return null;
  const data = await getDramSpot();

  const lines = [
    `### 메모리(DRAM) 가격 동향 — 현물가 ${data.updatedAt} 세션 기준`,
    ...data.items.map((i) => {
      const trend = data.series?.[i.name] ? seriesTrend(data.series[i.name].v) : consecutiveTrend(data.days, i.name);
      return (
        `- ${i.name}: $${i.avg} (세션 대비 ${i.changePct > 0 ? "+" : ""}${i.changePct}%)` +
        (trend ? ` — ${trend}` : "")
      );
    }),
  ];

  if (data.dxi) {
    lines.push(
      `- DXI 지수(메모리 시장 종합): ${Math.round(data.dxi.value).toLocaleString()} (${data.dxi.changePct > 0 ? "+" : ""}${data.dxi.changePct}%)`
    );
  }

  if (data.customs && data.customs.length >= 2) {
    const c = data.customs;
    const first = c[0];
    const lastC = c[c.length - 1];
    const pct = first.dram > 0 ? ((lastC.dram - first.dram) / first.dram) * 100 : 0;
    lines.push(
      `- 관세청 메모리 수출단가(월별, 계약 ASP 프록시, $천/kg): ` +
        c.map((x) => `${x.month.slice(2)} ${x.dram}`).join(" → ") +
        ` (${c.length}개월간 ${pct > 0 ? "+" : ""}${pct.toFixed(0)}%)` +
        " — 대량 수출은 사실상 계약물량이라 고정거래가의 공식 프록시"
    );
  }

  lines.push(
    `- 이 종목의 노출도: ${exposure}`,
    "- 해석 참고: 현물가는 전체 거래의 ~3%에 불과하지만 다음 분기 고정거래가(계약가)의 선행지표다. " +
      "절대 수준보다 방향·연속성·변곡점이 중요하며, 하락폭 축소 자체가 사이클 바닥 신호일 수 있다 " +
      "(메모리 주가는 실적에 6~9개월 선행). 수출단가는 계약가를 1~2개월 후행 반영한다. " +
      "HBM 매출은 장기계약이라 현물가와 무관하다."
  );
  return lines.join("\n");
}
