import { NextResponse } from "next/server";
import { getWatchlist } from "@/lib/watchlist";
import { getQuote } from "@/lib/kis";

// 저장 종목별 현재가 — kis 큐가 300ms 간격으로 직렬화하므로 종목 수에 비례해 느려진다
export async function GET() {
  const items = await getWatchlist();
  const results = await Promise.allSettled(items.map((i) => getQuote(i.code)));
  const quotes: Record<string, { price: number; change: number; changePct: number }> = {};
  items.forEach((item, i) => {
    const r = results[i];
    if (r.status === "fulfilled") quotes[item.code] = r.value;
  });
  return NextResponse.json(quotes);
}
