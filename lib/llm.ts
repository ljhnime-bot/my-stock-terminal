// 경량 단일 LLM 호출 — TradingAgents 설정(제공사·quick 모델·API 키)을 그대로 재사용한다.
// 멀티에이전트 파이프라인(Python)과 달리 짧은 분석은 TS에서 직접 호출한다.
import fs from "fs/promises";
import path from "path";

const ENV_FILE = path.join(process.cwd(), "TradingAgents", ".env");

function getValue(env: string, name: string): string {
  const m = env.match(new RegExp(`^${name}=(.*)$`, "m"));
  return m ? m[1].trim() : "";
}

export async function callLLM(system: string, user: string): Promise<string> {
  const env = await fs.readFile(ENV_FILE, "utf8").catch(() => "");
  const provider = getValue(env, "TRADINGAGENTS_LLM_PROVIDER") || "anthropic";
  const model = getValue(env, "TRADINGAGENTS_QUICK_THINK_LLM");

  if (provider === "anthropic") {
    const key = getValue(env, "ANTHROPIC_API_KEY");
    if (!key) throw new Error("AI 에이전트 설정에서 Anthropic API 키를 먼저 저장해 주세요.");
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: model || "claude-haiku-4-5",
        max_tokens: 1500,
        system,
        messages: [{ role: "user", content: user }],
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Anthropic 호출 실패: ${data.error?.message ?? `HTTP ${res.status}`}`);
    return (data.content as { text?: string }[]).map((b) => b.text ?? "").join("");
  }

  if (provider === "google") {
    const key = getValue(env, "GOOGLE_API_KEY");
    if (!key) throw new Error("AI 에이전트 설정에서 Google API 키를 먼저 저장해 주세요.");
    const m = model || "gemini-3.5-flash";
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${key}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
        }),
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(`Gemini 호출 실패: ${data.error?.message ?? `HTTP ${res.status}`}`);
    const parts = data.candidates?.[0]?.content?.parts as { text?: string }[] | undefined;
    if (!parts) throw new Error("Gemini 응답이 비어 있습니다 (무료 등급 호출 제한일 수 있음)");
    return parts.map((p) => p.text ?? "").join("");
  }

  throw new Error(`지원하지 않는 제공사: ${provider} (AI 에이전트 설정에서 anthropic 또는 google을 선택하세요)`);
}
