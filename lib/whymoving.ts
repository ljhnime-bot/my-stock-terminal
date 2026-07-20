// 등락 원인 실시간 분석 — 당일 장중 데이터(분봉·지수·뉴스·공시·종토방·수급)를
// 모아 LLM 1회 호출로 "지금 왜 오르고/내리는지"를 추정한다.
import { getTodaySnapshot, getMinuteCandles, getIndexQuote, getInvestorTrend } from "./kis";
import { getNews } from "./naver";
import { getBoardPosts } from "./community";
import { getCorps, getDisclosures } from "./dart";
import { buildDramSection } from "./dram";
import { callLLM } from "./llm";

const SYSTEM = `너는 한국 주식 데일리 브리핑 애널리스트다. 주어진 데이터만 근거로 이 종목이 지금 왜 오르고/내리고 있는지 추정하라.
- 첫 줄에 한 줄 요약을 **굵게** 쓴다.
- 시장 전체 요인(지수와 동반 등락)인지 종목 고유 요인인지 먼저 구분하라.
- 근거는 뉴스·공시·수급·종목토론실에서 시각/날짜와 함께 인용하라.
- 데이터에 없는 원인은 추측임을 명시하고, 근거가 부족하면 부족하다고 말하라.
- 당일 투자자별 수급은 장 마감 후에만 집계되므로 표시된 수급은 전일까지 데이터다.
- 한국어 마크다운으로 10줄 이내로 간결하게. 투자 권유 문구는 쓰지 않는다.`;

export type WhyResult = {
  analysis: string;
  quote: { price: number; change: number; changePct: number };
  generatedAt: string;
};

const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString()}`;

export async function analyzeWhyMoving(code: string, name: string): Promise<WhyResult> {
  // 스냅샷은 필수 — 등락 자체를 모르면 분석할 수 없다
  const snap = await getTodaySnapshot(code);
  const indexCode = /KOSDAQ|KSQ|코스닥/i.test(snap.market) ? "1001" : "0001";
  const indexName = indexCode === "1001" ? "코스닥" : "코스피";

  const corps = await getCorps().catch(() => []);
  const corp = corps.find((c) => c.code === code);

  // 나머지 소스는 실패해도 모을 수 있는 것만 모은다 (briefing.ts 패턴)
  const [minutes, index, news, board, disc, investors, dram] = await Promise.allSettled([
    getMinuteCandles(code),
    getIndexQuote(indexCode),
    getNews(name),
    getBoardPosts(code),
    corp ? getDisclosures(corp.corp) : Promise.reject(new Error("corp 없음")),
    getInvestorTrend(code),
    buildDramSection(code), // 메모리 노출 종목이 아니면 null
  ]);

  const now = new Date();
  const parts: string[] = [
    `## ${name} (${code}, ${snap.market} ${snap.sector})`,
    `분석 시각: ${now.toLocaleString("ko-KR", { hour12: false })}`,
    `당일 가격: 시가 ${snap.open.toLocaleString()} / 고가 ${snap.high.toLocaleString()} / 저가 ${snap.low.toLocaleString()} / 현재가 ${snap.price.toLocaleString()}원 (전일 대비 ${snap.changePct.toFixed(2)}%)`,
    `거래량: ${snap.volume.toLocaleString()}주 (전일 동시간 대비 ${snap.volumeRatePct}%)`,
  ];

  if (index.status === "fulfilled") {
    parts.push(
      `${indexName} 지수: ${index.value.value.toLocaleString()} (전일 대비 ${index.value.changePct.toFixed(2)}%)`
    );
  }

  if (dram.status === "fulfilled" && dram.value) {
    parts.push(dram.value);
  }

  if (minutes.status === "fulfilled" && minutes.value.length > 0) {
    parts.push(
      "### 최근 분봉 (시각 / 종가 / 거래량)\n" +
        minutes.value.map((c) => `- ${c.time} ${c.close.toLocaleString()} / ${c.volume.toLocaleString()}`).join("\n")
    );
  }

  if (investors.status === "fulfilled" && investors.value.length > 0) {
    parts.push(
      "### 투자자별 순매수 (주, 전일까지)\n" +
        investors.value
          .slice(0, 5)
          .map((r) => `- ${r.date}: 외국인 ${signed(r.foreign)} / 기관 ${signed(r.institution)} / 개인 ${signed(r.individual)}`)
          .join("\n")
    );
  }

  if (disc.status === "fulfilled" && disc.value.length > 0) {
    parts.push(
      "### 최근 공시 (DART)\n" +
        disc.value
          .slice(0, 5)
          .map((d) => `- ${d.date.slice(0, 4)}-${d.date.slice(4, 6)}-${d.date.slice(6)} ${d.title.trim()}`)
          .join("\n")
    );
  }

  if (news.status === "fulfilled" && news.value.length > 0) {
    parts.push(
      "### 최근 뉴스 (네이버, 최신순)\n" +
        news.value
          .map((n) => {
            const d = new Date(n.date);
            const ts = `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
            return `- [${ts}] ${n.title} — ${n.desc}`;
          })
          .join("\n")
    );
  }

  if (board.status === "fulfilled" && board.value.length > 0) {
    parts.push(
      "### 종목토론실 최근 글 (MM.DD HH:MM)\n" +
        board.value.slice(0, 15).map((p) => `- [${p.date}] ${p.title}`).join("\n")
    );
  }

  const analysis = await callLLM(SYSTEM, parts.join("\n\n"));
  return {
    analysis,
    quote: { price: snap.price, change: snap.change, changePct: snap.changePct },
    generatedAt: now.toISOString(),
  };
}
