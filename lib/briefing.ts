// AI 에이전트 분석 시작 전에 터미널이 가진 정보를 한 장으로 요약한다.
// 러너가 이 브리핑을 모든 에이전트의 공통 컨텍스트에 주입한다.
import { getChartData, getPriceDetail, getInvestorTrend, getCreditTrend, getShortSaleTrend, getInvestOpinions } from "./kis";
import { getResearchReports } from "./research";
import { analyze, evaluatePosition } from "./indicators";
import { getPositions } from "./positions";
import { getConsensus } from "./consensus";
import { getNews } from "./naver";
import { getCorps, getDisclosures } from "./dart";
import { buildDramSection } from "./dram";

const won = (n: number) => `${Math.round(n).toLocaleString()}원`;
const dirMark = (d: 1 | 0 | -1) => (d > 0 ? "▲" : d < 0 ? "▼" : "―");

// 각 데이터 소스는 실패할 수 있으므로 모을 수 있는 것만 모은다
export async function buildBriefing(code: string, marketName: string): Promise<string> {
  const corps = await getCorps().catch(() => []);
  const corp = corps.find((c) => c.code === code);
  const name = corp?.name ?? code;

  const [chart, detail, cons, news, disc, investors, credit, shortSale, opinions, reports, dram, positions] = await Promise.allSettled([
    getChartData(code),
    getPriceDetail(code),
    getConsensus(code),
    getNews(name),
    corp ? getDisclosures(corp.corp) : Promise.reject(new Error("corp 없음")),
    getInvestorTrend(code),
    getCreditTrend(code),
    getShortSaleTrend(code),
    getInvestOpinions(code),
    getResearchReports(code),
    buildDramSection(code), // 메모리 노출 종목이 아니면 null
    getPositions(),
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

      // 사용자 보유 포지션 — 있으면 에이전트가 신규 진입이 아닌 보유자 관점으로 조언하도록 주입
      const pos = positions.status === "fulfilled" ? positions.value.find((p) => p.code === code) : undefined;
      if (pos) {
        const ev = evaluatePosition(r, q.price, pos);
        parts.push(
          [
            "### 사용자 보유 포지션 (중요 — 이 사용자는 이미 보유 중이다)",
            `진입가 ${won(pos.entryPrice)} × ${pos.quantity.toLocaleString()}주 · 진입일 ${pos.entryDate}`,
            `현재 평가손익: ${ev.pnlPct > 0 ? "+" : ""}${ev.pnlPct.toFixed(1)}% (${ev.pnlAmount > 0 ? "+" : ""}${ev.pnlAmount.toLocaleString()}원)`,
            `터미널 권고 손절선: ${won(ev.stopFinal)} (고정 -8%와 기술적 손절 중 높은 쪽)`,
            `터미널 대응 판단: ${ev.action} — ${ev.rationale}`,
            "신규 진입 여부가 아니라 보유/부분 익절/손절/추가 매수 관점에서 조언하고, " +
              "권고 손절선에 대한 동의/수정/반대를 명시하라.",
          ].join("\n")
        );
      }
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

  const flowLines: string[] = [];
  if (investors.status === "fulfilled" && investors.value.length > 0) {
    const recent = investors.value.slice(0, 5);
    const sum = (k: "foreign" | "institution" | "individual") =>
      recent.reduce((a, r) => a + r[k], 0);
    const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString()}`;
    flowLines.push(
      `최근 ${recent.length}일 순매수(주): 외국인 ${signed(sum("foreign"))} / 기관 ${signed(sum("institution"))} / 개인 ${signed(sum("individual"))}`,
      ...recent.map(
        (r) => `- ${r.date}: 외국인 ${signed(r.foreign)} / 기관 ${signed(r.institution)} / 개인 ${signed(r.individual)}`
      )
    );
  }
  if (credit.status === "fulfilled" && credit.value.length > 0) {
    const cur = credit.value[0];
    const prev = credit.value[Math.min(9, credit.value.length - 1)];
    const diffPct = prev.balance > 0 ? (((cur.balance - prev.balance) / prev.balance) * 100).toFixed(1) : "-";
    flowLines.push(
      `신용잔고: ${cur.balance.toLocaleString()}주 (잔고율 ${cur.ratio}%, ${prev.date} 대비 ${Number(diffPct) > 0 ? "+" : ""}${diffPct}%)`
    );
  }
  if (shortSale.status === "fulfilled" && shortSale.value.length > 0) {
    const cur = shortSale.value[0];
    const recent = shortSale.value.slice(0, 10);
    const avg = recent.reduce((a, r) => a + r.ratio, 0) / recent.length;
    flowLines.push(
      `공매도: 최근일(${cur.date}) 비중 ${cur.ratio}% (10일 평균 ${avg.toFixed(2)}%), 체결량 ${cur.volume.toLocaleString()}주`
    );
  }
  if (flowLines.length > 0) {
    parts.push("### 수급 동향 (한국투자증권)\n" + flowLines.join("\n"));
  }

  if (dram.status === "fulfilled" && dram.value) {
    parts.push(dram.value);
  }

  const analystLines: string[] = [];
  if (opinions.status === "fulfilled" && opinions.value.length > 0) {
    const recent = opinions.value.slice(0, 10);
    const avg = Math.round(recent.reduce((a, o) => a + o.targetPrice, 0) / recent.length);
    analystLines.push(
      `최근 ${recent.length}건 평균 목표가: ${won(avg)}`,
      ...recent
        .slice(0, 5)
        .map((o) => `- ${o.date} ${o.broker}: ${o.opinion} / 목표가 ${won(o.targetPrice)}`)
    );
  }
  if (reports.status === "fulfilled" && reports.value.length > 0) {
    analystLines.push(
      "최신 리포트 (네이버 리서치):",
      ...reports.value
        .slice(0, 5)
        .map((p) => `- [${p.date} ${p.broker}] ${p.title}${p.summary ? ` — ${p.summary}` : ""}`)
    );
  }
  if (analystLines.length > 0) {
    parts.push("### 애널리스트 컨센서스\n" + analystLines.join("\n"));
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
