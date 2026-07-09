// AI 에이전트 분석 시작 전에 터미널이 가진 정보를 한 장으로 요약한다.
// 러너가 이 브리핑을 모든 에이전트의 공통 컨텍스트에 주입한다.
import { getChartData, getPriceDetail } from "./kis";
import { analyze } from "./indicators";
import { getConsensus } from "./consensus";
import { getNews } from "./naver";
import { getCorps, getDisclosures } from "./dart";

const won = (n: number) => `${Math.round(n).toLocaleString()}원`;
const dirMark = (d: 1 | 0 | -1) => (d > 0 ? "▲" : d < 0 ? "▼" : "―");

// 각 데이터 소스는 실패할 수 있으므로 모을 수 있는 것만 모은다
export async function buildBriefing(code: string, marketName: string): Promise<string> {
  const corps = await getCorps().catch(() => []);
  const corp = corps.find((c) => c.code === code);
  const name = corp?.name ?? code;

  const [chart, detail, cons, news, disc] = await Promise.allSettled([
    getChartData(code),
    getPriceDetail(code),
    getConsensus(code),
    getNews(name),
    corp ? getDisclosures(corp.corp) : Promise.reject(new Error("corp 없음")),
  ]);

  const parts: string[] = [
    "## 로컬 터미널 브리핑 (사용자의 주식 터미널이 계산한 참고 자료)",
    "이 자료는 한국투자증권 시세·OpenDART 공시·네이버 뉴스/컨센서스 기반이다. " +
      "분석에 적극 활용하되 독립적으로 검증하고, 동의하지 않는 부분은 근거를 들어 반박하라. " +
      "아래 가격 레벨(지지/저항/매수 계획/손절)은 원화 기준이며, 최종 판단에서 이 레벨들과의 " +
      "정합성(동의/수정/반대)을 명시적으로 언급하라.",
    `종목: ${name} (${code}, ${marketName})`,
  ];

  if (chart.status === "fulfilled") {
    const q = chart.value.quote;
    parts.push(
      `현재가: ${won(q.price)} (전일 대비 ${q.changePct.toFixed(2)}%), 거래량 ${q.volume.toLocaleString()}`
    );
    if (chart.value.candles.length > 60) {
      const r = analyze(chart.value.candles);
      const lines = [
        "### 터미널 기술적 분석 (룰 기반, 일봉 2년)",
        `판정: ${r.verdict} (점수 ${r.score > 0 ? "+" : ""}${r.score}) · 추세 국면: ${r.trendState}`,
        `지지선: ${r.levels.support ? won(r.levels.support) : "-"} / 저항선: ${r.levels.resistance ? won(r.levels.resistance) : "-"}`,
        `매수 계획: ${r.buyPlan.stance}`,
        ...r.buyPlan.entries.map((e) => `- ${e.label}: ${won(e.price)}`),
        r.buyPlan.stop !== null ? `- 손절선: ${won(r.buyPlan.stop)}` : "",
        `근거: ${r.buyPlan.rationale}`,
        `전략 제안: ${r.strategy}`,
        "세부 신호:",
        ...r.groups.flatMap((g) =>
          g.checks.map((c) => `- ${dirMark(c.dir)} [${g.name}] ${c.name}: ${c.detail}`)
        ),
      ];
      parts.push(lines.filter(Boolean).join("\n"));
    }
  }

  if (detail.status === "fulfilled") {
    const d = detail.value;
    parts.push(
      `밸류에이션: 시총 ${d.marketCap.toLocaleString()}억원 · PER ${d.per} · PBR ${d.pbr} · EPS ${d.eps.toLocaleString()} · ` +
        `52주 ${d.w52Low.toLocaleString()}~${d.w52High.toLocaleString()}원 · 외국인 소진율 ${d.foreignRate}%`
    );
  }

  if (cons.status === "fulfilled") {
    const t = cons.value.annual;
    const lines = t.rows.map(
      (row) =>
        `- ${row.title}: ` +
        row.values
          .map((v, i) => `${t.periods[i].title.replace(/\.$/, "")}${t.periods[i].isEstimate ? "(E)" : ""} ${v}`)
          .join(" / ")
    );
    parts.push("### 연간 실적·컨센서스 (단위: 억원, E=전망치)\n" + lines.join("\n"));
  }

  if (disc.status === "fulfilled" && disc.value.length > 0) {
    parts.push(
      "### 최근 공시 (DART)\n" +
        disc.value
          .slice(0, 8)
          .map((d) => `- ${d.date.slice(0, 4)}-${d.date.slice(4, 6)}-${d.date.slice(6)} ${d.title.trim()}`)
          .join("\n")
    );
  }

  if (news.status === "fulfilled" && news.value.length > 0) {
    parts.push(
      "### 최근 뉴스 (네이버)\n" +
        news.value
          .slice(0, 8)
          .map((n) => `- ${new Date(n.date).toISOString().slice(0, 10)} ${n.title}`)
          .join("\n")
    );
  }

  return parts.join("\n\n");
}
