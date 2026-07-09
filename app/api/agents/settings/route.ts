import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

const ENV_FILE = path.join(process.cwd(), "TradingAgents", ".env");

const KEY_VARS = {
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_API_KEY",
} as const;

type Provider = keyof typeof KEY_VARS;

function getValue(env: string, name: string): string {
  const m = env.match(new RegExp(`^${name}=(.*)$`, "m"));
  return m ? m[1].trim() : "";
}

function setValue(env: string, name: string, value: string): string {
  const re = new RegExp(`^${name}=.*$`, "m");
  return re.test(env) ? env.replace(re, () => `${name}=${value}`) : `${env}\n${name}=${value}\n`;
}

function toClient(env: string) {
  const keys = {} as Record<Provider, { hasKey: boolean; tail: string }>;
  for (const [provider, name] of Object.entries(KEY_VARS)) {
    const key = getValue(env, name);
    // 전체 키는 절대 브라우저로 보내지 않는다 — 끝 4자리만
    keys[provider as Provider] = { hasKey: key.length > 0, tail: key.slice(-4) };
  }
  return {
    provider: getValue(env, "TRADINGAGENTS_LLM_PROVIDER") || "anthropic",
    deepModel: getValue(env, "TRADINGAGENTS_DEEP_THINK_LLM"),
    quickModel: getValue(env, "TRADINGAGENTS_QUICK_THINK_LLM"),
    keys,
  };
}

export async function GET() {
  try {
    return NextResponse.json(toClient(await fs.readFile(ENV_FILE, "utf8")));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// 빈 값은 무시하므로 키 칸을 비워두고 저장하면 기존 키가 유지된다.
// apiKey는 body.provider(없으면 기존 provider)의 키 변수에 저장된다.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    let env = await fs.readFile(ENV_FILE, "utf8");

    if (typeof body.provider === "string" && body.provider) {
      if (!(body.provider in KEY_VARS)) {
        return NextResponse.json({ error: `지원하지 않는 제공사: ${body.provider}` }, { status: 400 });
      }
      env = setValue(env, "TRADINGAGENTS_LLM_PROVIDER", body.provider);
    }

    const fields: [string, string][] = [
      [body.deepModel, "TRADINGAGENTS_DEEP_THINK_LLM"],
      [body.quickModel, "TRADINGAGENTS_QUICK_THINK_LLM"],
      [body.apiKey, KEY_VARS[getValue(env, "TRADINGAGENTS_LLM_PROVIDER") as Provider] ?? KEY_VARS.anthropic],
    ];
    for (const [v, name] of fields) {
      if (typeof v === "string" && v.trim()) {
        env = setValue(env, name, v.trim().replace(/[\r\n]/g, ""));
      }
    }

    await fs.writeFile(ENV_FILE, env);
    return NextResponse.json(toClient(env));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
