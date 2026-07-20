"use client";

import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Provider = "anthropic" | "google";

type AgentSettings = {
  provider: Provider;
  deepModel: string;
  quickModel: string;
  keys: Record<Provider, { hasKey: boolean; tail: string }>;
};

const PROVIDERS: [Provider, string][] = [
  ["anthropic", "Anthropic Claude — 유료 (품질 우수)"],
  ["google", "Google Gemini — 무료 키 가능"],
];

// 제공사별 모델 (deep = 토론·결정, quick = 자료 정리)
const MODELS: Record<Provider, { deep: [string, string][]; quick: [string, string][]; keyHint: string }> = {
  anthropic: {
    deep: [
      ["claude-sonnet-5", "Claude Sonnet 5 — 권장 (성능·비용 균형)"],
      ["claude-opus-4-8", "Claude Opus 4.8 — 고성능"],
      ["claude-fable-5", "Claude Fable 5 — 최고 성능 · 고비용"],
      ["claude-haiku-4-5", "Claude Haiku 4.5 — 최저 비용"],
    ],
    quick: [
      ["claude-haiku-4-5", "Claude Haiku 4.5 — 권장 (빠르고 저렴)"],
      ["claude-sonnet-5", "Claude Sonnet 5 — 더 정확 · 더 비쌈"],
    ],
    keyHint: "sk-ant-... 붙여넣기 (console.anthropic.com)",
  },
  google: {
    deep: [
      ["gemini-3.5-flash", "Gemini 3.5 Flash — 권장 (무료 등급 사용 가능)"],
      ["gemini-3.1-pro-preview", "Gemini 3.1 Pro — 고성능 (무료 한도 매우 작음)"],
    ],
    quick: [
      ["gemini-3.1-flash-lite", "Gemini 3.1 Flash Lite — 권장 (가장 저렴/무료)"],
      ["gemini-3.5-flash", "Gemini 3.5 Flash — 더 정확"],
    ],
    keyHint: "AIza... 붙여넣기 (aistudio.google.com에서 무료 발급)",
  },
};

type AgentResult = {
  status: "none" | "running" | "done" | "error";
  code?: string;
  ticker?: string;
  date?: string;
  decision?: string;
  reports?: { title: string; content: string }[];
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  // 진행 상황 (러너가 LLM 호출마다 갱신)
  stage?: string;
  llmCalls?: number;
  updatedAt?: string;
};

// TradingAgents 그래프의 노드 이름 → 한국어 단계명 (진행 순서대로)
const STAGES: [string, string][] = [
  ["Market Analyst", "시장 분석"],
  ["Sentiment Analyst", "심리 분석"],
  ["News Analyst", "뉴스 분석"],
  ["Fundamentals Analyst", "펀더멘털"],
  ["Bull Researcher", "강세론"],
  ["Bear Researcher", "약세론"],
  ["Research Manager", "리서치 결론"],
  ["Trader", "트레이더"],
  ["Aggressive Analyst", "리스크(공격)"],
  ["Neutral Analyst", "리스크(중립)"],
  ["Conservative Analyst", "리스크(보수)"],
  ["Portfolio Manager", "최종 결정"],
];

async function fetchStatus(code: string): Promise<AgentResult> {
  const res = await fetch(`/api/agents/${code}`);
  return res.json();
}

function decisionClass(decision: string) {
  if (/BUY|OVERWEIGHT|매수|비중\s*확대/i.test(decision)) return "up";
  if (/SELL|UNDERWEIGHT|매도|비중\s*축소/i.test(decision)) return "down";
  return "dim";
}

function SettingsBox({ settings, onSaved }: {
  settings: AgentSettings;
  onSaved: (s: AgentSettings) => void;
}) {
  const [provider, setProvider] = useState<Provider>(settings.provider);
  const [deep, setDeep] = useState(settings.deepModel);
  const [quick, setQuick] = useState(settings.quickModel);
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const models = MODELS[provider];
  const savedKey = settings.keys[provider];

  const changeProvider = (p: Provider) => {
    setProvider(p);
    // 제공사가 바뀌면 그 제공사의 권장 모델로 초기화
    setDeep(p === settings.provider ? settings.deepModel : MODELS[p].deep[0][0]);
    setQuick(p === settings.provider ? settings.quickModel : MODELS[p].quick[0][0]);
    setKey("");
  };

  const save = async () => {
    setSaving(true);
    setMsg("");
    try {
      const r = await fetch("/api/agents/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, deepModel: deep, quickModel: quick, apiKey: key }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      onSaved(data);
      setKey("");
      setMsg("저장됨 — 다음 분석부터 적용됩니다");
    } catch (e) {
      setMsg(`저장 실패: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="agent-settings">
      <div className="agent-settings-row">
        <label>AI 제공사</label>
        <select value={provider} onChange={(e) => changeProvider(e.target.value as Provider)}>
          {PROVIDERS.map(([v, label]) => (
            <option key={v} value={v}>{label}</option>
          ))}
        </select>
      </div>
      <div className="agent-settings-row">
        <label>깊은 분석 모델</label>
        <select value={deep} onChange={(e) => setDeep(e.target.value)}>
          {models.deep.map(([v, label]) => (
            <option key={v} value={v}>{label}</option>
          ))}
        </select>
      </div>
      <div className="agent-settings-row">
        <label>빠른 작업 모델</label>
        <select value={quick} onChange={(e) => setQuick(e.target.value)}>
          {models.quick.map(([v, label]) => (
            <option key={v} value={v}>{label}</option>
          ))}
        </select>
      </div>
      <div className="agent-settings-row">
        <label>API 키</label>
        <input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={
            savedKey.hasKey ? `입력됨 (끝자리 …${savedKey.tail}) — 바꿀 때만 입력` : models.keyHint
          }
        />
      </div>
      {provider === "google" && (
        <div className="agent-settings-row">
          <span className="dim">
            무료 등급은 분당 호출 제한이 있어 분석이 더 오래 걸리거나 중간에 실패할 수 있습니다.
          </span>
        </div>
      )}
      <div className="agent-settings-row">
        <span className="dim">{msg || "키는 이 PC의 설정 파일에만 저장됩니다"}</span>
        <button className="agent-btn small" onClick={save} disabled={saving}>
          {saving ? "저장 중…" : "저장"}
        </button>
      </div>
    </div>
  );
}

function verdictSide(v: string) {
  return v.includes("매수") ? "up" : v.includes("매도") ? "down" : "dim";
}

export default function AgentPanel({ code, localVerdict }: { code: string; localVerdict?: string }) {
  const [res, setRes] = useState<AgentResult>({ status: "none" });
  const [settings, setSettings] = useState<AgentSettings | null>(null);

  // 설정은 종목과 무관 — 최초 1회 로드
  useEffect(() => {
    fetch("/api/agents/settings")
      .then((r) => r.json())
      .then((d) => !d.error && setSettings(d))
      .catch(() => {});
  }, []);

  // 종목 변경 시 저장된 결과 로드
  useEffect(() => {
    let alive = true;
    setRes({ status: "none" });
    fetchStatus(code)
      .then((d) => alive && setRes(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [code]);

  // 실행 중이면 5초마다 폴링 + 경과 시간 표시용 1초 시계
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (res.status !== "running") return;
    const poll = setInterval(() => {
      fetchStatus(code).then(setRes).catch(() => {});
    }, 5_000);
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [res.status, code]);

  const start = async () => {
    setRes({ status: "running", startedAt: new Date().toISOString() });
    const r = await fetch(`/api/agents/${code}`, { method: "POST" });
    const data = await r.json();
    setRes(r.ok ? data : { status: "error", error: data.error });
  };

  return (
    <section className="panel">
      <h3>
        AI 에이전트 분석
        <em>TradingAgents 멀티에이전트 (분석가 → 리서치 토론 → 트레이더 → 리스크) · 참고용</em>
      </h3>

      {settings && (
        <details className="agent-settings-wrap" open={!settings.keys[settings.provider].hasKey}>
          <summary>⚙ AI 제공사 · 모델 · API 키 설정</summary>
          <SettingsBox settings={settings} onSaved={setSettings} />
        </details>
      )}

      {res.status === "none" && (
        <div className="agent-start">
          <p className="dim">
            애널리스트·리서처·트레이더 에이전트들이 토론을 거쳐 매수/매도/보유 의견을 만듭니다.
            완료까지 5~10분 정도 걸립니다.
          </p>
          {settings && !settings.keys[settings.provider].hasKey ? (
            <p className="error">위 설정에서 API 키를 먼저 저장해 주세요.</p>
          ) : (
            <button className="agent-btn" onClick={start}>
              분석 실행
            </button>
          )}
        </div>
      )}

      {res.status === "running" && (() => {
        const started = res.startedAt ? new Date(res.startedAt).getTime() : now;
        const lastAct = new Date(res.updatedAt ?? res.startedAt ?? now).getTime();
        const elapsed = Math.max(0, Math.floor((now - started) / 1000));
        const sinceAct = Math.max(0, Math.floor((now - lastAct) / 1000));
        const idx = STAGES.findIndex(([name]) => name === res.stage);
        return (
          <div className="agent-progress">
            <div>
              분석 진행 중 · 경과 {Math.floor(elapsed / 60)}분 {elapsed % 60}초 · AI 호출{" "}
              {res.llmCalls ?? 0}회
            </div>
            <div className="agent-stages">
              {STAGES.map(([name, ko], i) => (
                <span
                  key={name}
                  className={`stage${idx >= 0 && i < idx ? " done" : ""}${i === idx ? " current" : ""}`}
                >
                  {idx >= 0 && i < idx ? "✓ " : ""}
                  {ko}
                </span>
              ))}
            </div>
            <div className={sinceAct > 300 ? "error" : "dim"}>
              마지막 활동: {sinceAct}초 전
              {sinceAct > 90 &&
                sinceAct <= 300 &&
                " — 무료 등급의 호출 제한 대기 중일 수 있어요. 조금 더 기다려 주세요."}
              {sinceAct > 300 &&
                " — 5분 이상 응답이 없습니다. 멈춘 것일 수 있으니 잠시 후에도 그대로면 서버(bat)를 재시작해 보세요."}
            </div>
          </div>
        );
      })()}

      {res.status === "error" && (
        <div>
          <div className="error agent-error">{res.error}</div>
          <button className="agent-btn" onClick={start}>
            다시 실행
          </button>
        </div>
      )}

      {res.status === "done" && (
        <div>
          <div className="agent-head">
            <span className={`agent-decision ${decisionClass(res.decision ?? "")}`}>
              {res.decision}
            </span>
            {localVerdict && (() => {
              const ai = decisionClass(res.decision ?? "");
              const local = verdictSide(localVerdict);
              const both = ai !== "dim" && local !== "dim";
              return (
                <span className="agent-compare">
                  차트 기술적 분석: <b className={local}>{localVerdict}</b>
                  {both && (
                    <b className={ai === local ? "up" : "down"}>
                      {ai === local ? " → 일치" : " → 충돌"}
                    </b>
                  )}
                </span>
              );
            })()}
            <span className="dim num">
              {res.ticker} · {res.date} 기준
            </span>
            <button className="agent-btn small" onClick={start}>
              다시 실행
            </button>
          </div>
          {res.reports?.map((r) => (
            <details key={r.title} className="agent-report">
              <summary>{r.title}</summary>
              <div className="md">
                {/* singleTilde: false — "75~80%" 같은 범위 표기가 취소선으로 바뀌는 것 방지 */}
                <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }]]}>{r.content}</ReactMarkdown>
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
