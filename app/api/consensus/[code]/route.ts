import { NextRequest, NextResponse } from "next/server";
import { getConsensus } from "@/lib/consensus";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  try {
    return NextResponse.json(await getConsensus(code));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
