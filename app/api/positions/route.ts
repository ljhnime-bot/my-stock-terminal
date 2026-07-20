import { NextRequest, NextResponse } from "next/server";
import { getPositions, savePositions, type Position } from "@/lib/positions";

export async function GET() {
  return NextResponse.json({ items: await getPositions() });
}

export async function POST(req: NextRequest) {
  try {
    const { action, item } = (await req.json()) as { action: "set" | "remove"; item: Position };
    if (!item?.code) return NextResponse.json({ error: "item.code 없음" }, { status: 400 });
    let items = await getPositions();
    if (action === "set") {
      if (!(item.entryPrice > 0) || !(item.quantity > 0)) {
        return NextResponse.json({ error: "진입가/수량이 올바르지 않습니다" }, { status: 400 });
      }
      items = [...items.filter((i) => i.code !== item.code), item];
    } else if (action === "remove") {
      items = items.filter((i) => i.code !== item.code);
    }
    await savePositions(items);
    return NextResponse.json({ items });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
