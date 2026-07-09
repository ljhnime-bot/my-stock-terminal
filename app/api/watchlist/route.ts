import { NextRequest, NextResponse } from "next/server";
import { getWatchlist, saveWatchlist } from "@/lib/watchlist";
import type { Corp } from "@/lib/dart";

export async function GET() {
  return NextResponse.json({ items: await getWatchlist() });
}

export async function POST(req: NextRequest) {
  try {
    const { action, item } = (await req.json()) as { action: "add" | "remove"; item: Corp };
    if (!item?.code) return NextResponse.json({ error: "item.code 없음" }, { status: 400 });
    let items = await getWatchlist();
    if (action === "add" && !items.some((i) => i.code === item.code)) {
      items = [...items, item];
    } else if (action === "remove") {
      items = items.filter((i) => i.code !== item.code);
    }
    await saveWatchlist(items);
    return NextResponse.json({ items });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
