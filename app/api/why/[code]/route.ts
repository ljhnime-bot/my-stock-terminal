import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { analyzeWhyMoving } from "@/lib/whymoving";

const WHY_DIR = path.join(process.cwd(), ".cache", "why");
const file = (code: string) => path.join(WHY_DIR, `${code}.json`);

// 마지막 분석 결과 — 화면 진입 시 직전 분석을 즉시 보여주기 위한 캐시
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  try {
    return NextResponse.json(JSON.parse(await fs.readFile(file(code), "utf8")));
  } catch {
    return NextResponse.json({ status: "none" });
  }
}

// 분석 실행 — 데이터 수집 + LLM 1회 호출 (10~20초, 동기 응답)
export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const name = req.nextUrl.searchParams.get("name") || code;
  try {
    const result = await analyzeWhyMoving(code, name);
    const data = { status: "done", code, ...result };
    await fs.mkdir(WHY_DIR, { recursive: true });
    await fs.writeFile(file(code), JSON.stringify(data));
    return NextResponse.json(data);
  } catch (e) {
    return NextResponse.json({ status: "error", error: (e as Error).message }, { status: 500 });
  }
}
