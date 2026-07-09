import { NextRequest, NextResponse } from "next/server";
import { getChartData, getPriceDetail } from "@/lib/kis";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  try {
    const [chart, detail] = await Promise.all([getChartData(code), getPriceDetail(code)]);
    return NextResponse.json({ ...chart, detail });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
