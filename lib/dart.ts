import fs from "fs/promises";
import path from "path";
import { unzipSync } from "fflate";

const CACHE_DIR = path.join(process.cwd(), ".cache");
const CORPS_FILE = path.join(CACHE_DIR, "corps.json");

const key = () => process.env.DART_API_KEY!;

export type Corp = { name: string; code: string; corp: string };

// 상장사 목록 (종목명 ↔ 종목코드 ↔ DART 고유번호) — 최초 1회 다운로드 후 캐시
export async function getCorps(): Promise<Corp[]> {
  try {
    return JSON.parse(await fs.readFile(CORPS_FILE, "utf8"));
  } catch {}

  const res = await fetch(`https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key=${key()}`);
  if (!res.ok) throw new Error(`DART corpCode 다운로드 실패 (HTTP ${res.status})`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
    // zip이 아니면 에러 XML이 온 것 (키 오류 등)
    throw new Error(`DART corpCode 응답 오류: ${new TextDecoder().decode(buf.slice(0, 200))}`);
  }
  const files = unzipSync(buf);
  const xml = new TextDecoder("utf-8").decode(files["CORPCODE.xml"]);

  const corps: Corp[] = [];
  const re =
    /<list>[\s\S]*?<corp_code>(.*?)<\/corp_code>[\s\S]*?<corp_name>(.*?)<\/corp_name>[\s\S]*?<stock_code>(.*?)<\/stock_code>[\s\S]*?<\/list>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const stock = m[3].trim();
    if (stock.length === 6) {
      corps.push({ corp: m[1].trim(), name: m[2].trim(), code: stock });
    }
  }
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(CORPS_FILE, JSON.stringify(corps));
  return corps;
}

export type Disclosure = { title: string; no: string; date: string; filer: string };

// 최근 1년 공시 목록
export async function getDisclosures(corp: string): Promise<Disclosure[]> {
  const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
  const params = new URLSearchParams({
    crtfc_key: key(),
    corp_code: corp,
    bgn_de: ymd(new Date(Date.now() - 365 * 86_400_000)),
    end_de: ymd(new Date()),
    page_count: "20",
  });
  const res = await fetch(`https://opendart.fss.or.kr/api/list.json?${params}`);
  const data = await res.json();
  if (data.status === "013") return []; // 조회 결과 없음
  if (data.status !== "000") throw new Error(`DART 공시 조회 실패: ${data.message}`);
  return (data.list as Record<string, string>[]).map((r) => ({
    title: r.report_nm,
    no: r.rcept_no,
    date: r.rcept_dt,
    filer: r.flr_nm,
  }));
}
