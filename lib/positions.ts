import fs from "fs/promises";
import path from "path";

// 사용자 보유 포지션 — 종목당 1개 (평균단가 개념)
export type Position = {
  code: string;
  name: string;
  entryPrice: number; // 평균 진입가 (원)
  quantity: number; // 보유 수량 (주)
  entryDate: string; // 진입일 YYYY-MM-DD
};

const POSITIONS_FILE = path.join(process.cwd(), ".cache", "positions.json");

export async function getPositions(): Promise<Position[]> {
  try {
    return JSON.parse(await fs.readFile(POSITIONS_FILE, "utf8"));
  } catch {
    return [];
  }
}

export async function savePositions(items: Position[]): Promise<void> {
  await fs.mkdir(path.dirname(POSITIONS_FILE), { recursive: true });
  await fs.writeFile(POSITIONS_FILE, JSON.stringify(items));
}
