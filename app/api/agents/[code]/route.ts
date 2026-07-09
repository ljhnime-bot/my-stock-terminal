import { NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import fs from "fs/promises";
import path from "path";
import { getMarketName } from "@/lib/kis";
import { buildBriefing } from "@/lib/briefing";

const AGENTS_DIR = path.join(process.cwd(), ".cache", "agents");
const PYTHON = path.join(process.cwd(), "TradingAgents", ".venv", "Scripts", "python.exe");
const RUNNER = path.join(process.cwd(), "scripts", "run_agents.py");

const statusFile = (code: string) => path.join(AGENTS_DIR, `${code}.json`);

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// 실행 상태·결과 조회 — 러너가 .cache/agents/<code>.json을 갱신한다.
// 러너 프로세스가 죽었는데 상태가 running으로 남아 있으면 error로 전환한다.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  try {
    let data = JSON.parse(await fs.readFile(statusFile(code), "utf8"));
    if (data.status === "running" && data.pid && !pidAlive(data.pid)) {
      // 방금 done/error로 끝났을 수 있으니 다시 읽어 확인
      data = JSON.parse(await fs.readFile(statusFile(code), "utf8"));
      if (data.status === "running") {
        let tail = "";
        try {
          const log = await fs.readFile(path.join(AGENTS_DIR, `${code}.log`), "utf8");
          tail = log.split(/\r?\n/).filter(Boolean).slice(-8).join("\n");
        } catch {}
        data = {
          ...data,
          status: "error",
          error:
            "분석 프로세스가 예기치 않게 종료되었습니다. 다시 실행해 보세요." +
            (tail ? `\n\n[로그 끝부분]\n${tail}` : ""),
          finishedAt: new Date().toISOString(),
        };
        await fs.writeFile(statusFile(code), JSON.stringify(data));
      }
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ status: "none" });
  }
}

// 분석 시작 — Python 러너를 백그라운드로 띄우고 즉시 응답
export async function POST(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  try {
    // 이미 실행 중이면 중복 실행 방지 — 프로세스 생존으로 판단
    // (pid가 없는 옛 형식이면 30분 경과 시 재실행 허용)
    try {
      const cur = JSON.parse(await fs.readFile(statusFile(code), "utf8"));
      if (cur.status === "running") {
        if (cur.pid ? pidAlive(cur.pid) : Date.now() - new Date(cur.startedAt).getTime() < 30 * 60_000) {
          return NextResponse.json(cur);
        }
      }
    } catch {}

    // KIS 시장 구분으로 야후 티커 접미사 확정 (코스닥 → .KQ)
    // rprs_mrkt_kor_name 예시: KOSPI, KOSPI200, KOSDAQ, KSQ150, 코스닥
    const market = await getMarketName(code);
    const suffix = /KOSDAQ|KSQ|코스닥/i.test(market) ? ".KQ" : ".KS";

    await fs.mkdir(AGENTS_DIR, { recursive: true });

    // 터미널의 기술적 분석·컨센서스·공시·뉴스를 에이전트 공통 컨텍스트로 전달
    const briefingFile = path.join(AGENTS_DIR, `${code}.briefing.md`);
    try {
      await fs.writeFile(briefingFile, await buildBriefing(code, market), "utf8");
    } catch {
      await fs.rm(briefingFile, { force: true }); // 브리핑 실패 시 이전 것을 쓰지 않도록 제거
    }

    const running = { status: "running", code, startedAt: new Date().toISOString() };
    await fs.writeFile(statusFile(code), JSON.stringify(running));

    // 로그는 러너가 .cache/agents/<code>.log에 직접 쓴다 (파일 핸들 상속 없음)
    spawn(PYTHON, ["-X", "utf8", RUNNER, code, suffix], {
      cwd: process.cwd(),
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    }).unref();

    return NextResponse.json(running);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
