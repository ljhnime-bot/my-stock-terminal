import fs from "fs/promises";
import path from "path";
import type { Corp } from "./dart";

const WATCHLIST_FILE = path.join(process.cwd(), ".cache", "watchlist.json");

export async function getWatchlist(): Promise<Corp[]> {
  try {
    return JSON.parse(await fs.readFile(WATCHLIST_FILE, "utf8"));
  } catch {
    return [];
  }
}

export async function saveWatchlist(items: Corp[]): Promise<void> {
  await fs.mkdir(path.dirname(WATCHLIST_FILE), { recursive: true });
  await fs.writeFile(WATCHLIST_FILE, JSON.stringify(items));
}
