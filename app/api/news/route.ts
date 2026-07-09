import { NextRequest, NextResponse } from "next/server";
import { getNews } from "@/lib/naver";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!q) return NextResponse.json([]);
  try {
    return NextResponse.json(await getNews(q));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
