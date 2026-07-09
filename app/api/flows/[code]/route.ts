import { NextRequest, NextResponse } from "next/server";
import { getInvestorTrend, getCreditTrend, getShortSaleTrend } from "@/lib/kis";

// 일부 소스가 실패해도 나머지는 보여준다 (실패한 항목은 null)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [investors, credit, shortSale] = await Promise.allSettled([
    getInvestorTrend(code),
    getCreditTrend(code),
    getShortSaleTrend(code),
  ]);
  return NextResponse.json({
    investors: investors.status === "fulfilled" ? investors.value : null,
    credit: credit.status === "fulfilled" ? credit.value : null,
    shortSale: shortSale.status === "fulfilled" ? shortSale.value : null,
  });
}
