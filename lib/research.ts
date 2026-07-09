// 네이버 증권 리서치 — 종목 리포트 목록 + 한줄요약 (페이지가 EUC-KR이라 별도 디코딩)
import { strip } from "./naver";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";

export type ResearchReport = {
  nid: string;
  title: string;
  broker: string;
  date: string; // YY.MM.DD
  pdf: string | null;
  summary: string | null; // 리포트 본문 첫 헤드라인 (애널리스트가 쓴 한줄요약)
};

async function fetchEucKr(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": UA }, cache: "no-store" });
  return new TextDecoder("euc-kr").decode(new Uint8Array(await res.arrayBuffer()));
}

export async function getResearchReports(code: string, count = 6): Promise<ResearchReport[]> {
  const html = await fetchEucKr(
    `https://finance.naver.com/research/company_list.naver?searchType=itemCode&itemCode=${code}`
  );
  const rows = [
    ...html.matchAll(
      /company_read\.naver\?nid=(\d+)[^>]*>([^<]+)<\/a><\/td>\s*<td>([^<]*)<\/td>\s*<td class="file">\s*(?:<a href="([^"]+)")?[\s\S]*?<td class="date"[^>]*>([\d.]+)<\/td>/g
    ),
  ];
  const reports: ResearchReport[] = rows.slice(0, count).map((m) => ({
    nid: m[1],
    title: strip(m[2]),
    broker: m[3].trim(),
    pdf: m[4] ?? null,
    date: m[5],
    summary: null,
  }));

  // 상세 페이지에서 헤드라인 추출 — 실패해도 목록은 유지
  await Promise.all(
    reports.map(async (r) => {
      try {
        const detail = await fetchEucKr(
          `https://finance.naver.com/research/company_read.naver?nid=${r.nid}`
        );
        const cnt = detail.indexOf('class="view_cnt"');
        if (cnt < 0) return;
        const start = detail.indexOf(">", cnt) + 1;
        const region = detail.slice(start, start + 4000);
        const m = region.match(/<strong>([\s\S]*?)<\/strong>/);
        if (m) {
          r.summary = strip(m[1]).replace(/\s+/g, " ").trim();
        } else {
          // 헤드라인이 없는 리포트는 본문 첫 문장으로 대체
          const text = strip(region.replace(/<[^>]+>/g, " "))
            .replace(/\s+/g, " ")
            .replace(/^["'\s]+/, "")
            .trim();
          r.summary = text ? text.slice(0, 90) : null;
        }
      } catch {}
    })
  );
  return reports;
}
