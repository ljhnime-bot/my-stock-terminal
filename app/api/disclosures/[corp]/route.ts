import { NextRequest, NextResponse } from "next/server";
import { getDisclosures } from "@/lib/dart";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ corp: string }> }) {
  const { corp } = await params;
  try {
    return NextResponse.json(await getDisclosures(corp));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
