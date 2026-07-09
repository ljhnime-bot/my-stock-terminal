// 네이버 증권 모바일 JSON (FnGuide 컨센서스 중계) — 비공식 API라 형식이 바뀔 수 있음

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";

export type FinTable = {
  periods: { title: string; isEstimate: boolean }[];
  rows: { title: string; values: string[] }[];
};

export type Consensus = {
  annual: FinTable;
  quarter: FinTable;
  // 가장 가까운 전망 연도의 EPS/PER (선행 지표 헤드라인용)
  forward: { label: string; eps: string; per: string } | null;
};

const WANT = ["매출액", "영업이익", "당기순이익", "EPS", "PER", "ROE"];

async function fetchTable(code: string, type: "annual" | "quarter"): Promise<FinTable> {
  const res = await fetch(`https://m.stock.naver.com/api/stock/${code}/finance/${type}`, {
    headers: { "user-agent": UA },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`네이버 실적 조회 실패 (HTTP ${res.status})`);
  const data = await res.json();
  const tr = data.financeInfo.trTitleList as { isConsensus: string; title: string; key: string }[];
  const rowList = data.financeInfo.rowList as {
    title: string;
    columns: Record<string, { value: string } | undefined>;
  }[];
  return {
    periods: tr.map((t) => ({ title: t.title, isEstimate: t.isConsensus === "Y" })),
    rows: rowList
      .filter((r) => WANT.includes(r.title))
      .map((r) => ({ title: r.title, values: tr.map((t) => r.columns[t.key]?.value ?? "-") })),
  };
}

export async function getConsensus(code: string): Promise<Consensus> {
  const [annual, quarter] = await Promise.all([
    fetchTable(code, "annual"),
    fetchTable(code, "quarter"),
  ]);

  let forward: Consensus["forward"] = null;
  const estIdx = annual.periods.findIndex((p) => p.isEstimate);
  if (estIdx >= 0) {
    forward = {
      label: annual.periods[estIdx].title.replace(/\.$/, ""),
      eps: annual.rows.find((r) => r.title === "EPS")?.values[estIdx] ?? "-",
      per: annual.rows.find((r) => r.title === "PER")?.values[estIdx] ?? "-",
    };
  }
  return { annual, quarter, forward };
}
