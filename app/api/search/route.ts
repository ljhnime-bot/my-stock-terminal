import { NextRequest, NextResponse } from "next/server";
import { getCorps } from "@/lib/dart";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!q) return NextResponse.json([]);
  try {
    const corps = await getCorps();
    const results = corps
      .filter((c) => c.name.includes(q) || c.code.startsWith(q))
      .slice(0, 15);
    return NextResponse.json(results);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
