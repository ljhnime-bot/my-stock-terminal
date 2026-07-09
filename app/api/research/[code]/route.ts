import { NextRequest, NextResponse } from "next/server";
import { getInvestOpinions } from "@/lib/kis";
import { getResearchReports } from "@/lib/research";

// 일부 소스가 실패해도 나머지는 보여준다 (실패한 항목은 null)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [opinions, reports] = await Promise.allSettled([
    getInvestOpinions(code),
    getResearchReports(code),
  ]);
  return NextResponse.json({
    opinions: opinions.status === "fulfilled" ? opinions.value : null,
    reports: reports.status === "fulfilled" ? reports.value : null,
  });
}
