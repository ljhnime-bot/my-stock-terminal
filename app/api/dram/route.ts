import { NextResponse } from "next/server";
import { getDramSpot } from "@/lib/dram";

export async function GET() {
  try {
    return NextResponse.json(await getDramSpot());
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
