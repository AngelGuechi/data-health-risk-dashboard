import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  ComposedChart, Line, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import {
  Activity, AlertTriangle, ShieldCheck, Zap, TrendingUp, TrendingDown, Minus,
  Database, RotateCcw, Cpu, Radio, Bot, Send,
} from "lucide-react";

// ---- Health model: 40% Quality, 30% Freshness, 20% Availability, 10% Reliability ----
const W = { q: 0.4, f: 0.3, a: 0.2, r: 0.1 };
const health = (c) => Math.round(c.q * W.q + c.f * W.f + c.a * W.a + c.r * W.r);
const status = (s) => (s >= 90 ? "Healthy" : s >= 80 ? "Warning" : "Critical");

const SK = {
  Healthy: { txt: "text-emerald-400", bg: "bg-emerald-500/10", bd: "border-emerald-500/30", dot: "bg-emerald-400", hex: "#34d399", stroke: "#059669" },
  Warning: { txt: "text-amber-400", bg: "bg-amber-500/10", bd: "border-amber-500/30", dot: "bg-amber-400", hex: "#fbbf24", stroke: "#d97706" },
  Critical: { txt: "text-red-400", bg: "bg-red-500/10", bd: "border-red-500/40", dot: "bg-red-400", hex: "#f87171", stroke: "#dc2626" },
};

const BASE = {
  "Market Data":        { q: 93, f: 92, a: 90, r: 90, sla: 99, trend: "up",   dom: "Reference" },
  "Trade Data":         { q: 86, f: 88, a: 92, r: 90, sla: 96, trend: "down", dom: "Transactions" },
  "Portfolio Holdings": { q: 96, f: 95, a: 94, r: 92, sla: 99, trend: "up",   dom: "Positions" },
  "Risk Exposure":      { q: 90, f: 89, a: 91, r: 92, sla: 98, trend: "flat", dom: "Risk" },
  "Performance Returns":{ q: 85, f: 88, a: 89, r: 88, sla: 95, trend: "down", dom: "Performance" },
  "AUM Data":           { q: 99, f: 98, a: 97, r: 96, sla: 99, trend: "up",   dom: "Reporting" },
};
const FAIL = {
  "Market Data":        { q: -38, f: -72, a: -60, r: 0,   sla: -39 },
  "Trade Data":         { q: -10, f: -25, a: -3,  r: -2,  sla: -8 },
  "Portfolio Holdings": { q: -8,  f: -22, a: -3,  r: -2,  sla: -7 },
  "Risk Exposure":      { q: -22, f: -24, a: -4,  r: -3,  sla: -11 },
  "Performance Returns":{ q: -10, f: -22, a: -4,  r: -2,  sla: -8 },
  "AUM Data":           { q: -7,  f: -26, a: -11, r: -2,  sla: -10 },
};

const LINEAGE = [
  ["Market Data", "Trade Data"], ["Trade Data", "Portfolio Holdings"],
  ["Portfolio Holdings", "Risk Exposure"], ["Portfolio Holdings", "Performance Returns"],
  ["Risk Exposure", "AUM Data"], ["Performance Returns", "AUM Data"],
];
const DOWNSTREAM = ["Trade Data", "Portfolio Holdings", "Risk Exposure", "Performance Returns", "AUM Data"];

// embedded risk-exposure dataset (mirrors backend risk_exposure.json) so chat can reason over it
const RISK = [
  { id: "RSK-500", portfolio: "Emerging Markets", sector: "Technology",  region: "APAC",          asset_class: "Equity",       exposure_usd: 64667019, var_95: 2601606 },
  { id: "RSK-501", portfolio: "Balanced Growth",  sector: "Energy",      region: "Europe",        asset_class: "Fixed Income", exposure_usd: 59376562, var_95: 2996064 },
  { id: "RSK-502", portfolio: "Global Equity",    sector: "Healthcare",  region: "Europe",        asset_class: "Commodity",    exposure_usd: 17144184, var_95: 541336 },
  { id: "RSK-503", portfolio: "US Core Bond",     sector: "Industrials", region: "Europe",        asset_class: "FX",           exposure_usd: 94536134, var_95: 3127954 },
  { id: "RSK-504", portfolio: "Global Equity",    sector: "Healthcare",  region: "APAC",          asset_class: "FX",           exposure_usd: 103694622, var_95: 2300095 },
  { id: "RSK-505", portfolio: "Emerging Markets", sector: "Healthcare",  region: "North America", asset_class: "Fixed Income", exposure_usd: 86980690, var_95: 3128429 },
  { id: "RSK-506", portfolio: "Balanced Growth",  sector: "Consumer",    region: "LATAM",         asset_class: "FX",           exposure_usd: 108019702, var_95: 2094773 },
  { id: "RSK-507", portfolio: "Balanced Growth",  sector: "Industrials", region: "Europe",        asset_class: "Commodity",    exposure_usd: 8629773, var_95: 381680 },
];

const IMPACTS = ["Executive AUM Dashboard Delayed", "Risk Reports Inaccurate", "Performance Attribution Stale"];

const POS = {
  "Market Data": [225, 15], "Trade Data": [225, 105], "Portfolio Holdings": [225, 195],
  "Risk Exposure": [95, 295], "Performance Returns": [355, 295], "AUM Data": [225, 390],
};
const cx = (n) => POS[n][0] + 75, top = (n) => POS[n][1], bot = (n) => POS[n][1] + 50;
const clamp = (v) => Math.max(0, Math.min(100, v));
const fmt = (n) => "$" + (n / 1e6).toFixed(1) + "M";
const TrendIcon = ({ t }) =>
  t === "up" ? <TrendingUp size={15} className="text-emerald-400" /> :
  t === "down" ? <TrendingDown size={15} className="text-red-400" /> :
  <Minus size={15} className="text-slate-500" />;

export default function Data360() {
  const [failed, setFailed] = useState(false);
  const [chat, setChat] = useState([
    { role: "assistant", content: "Ask me about asset health, SLA, lineage impact, or risk exposure — e.g. \u201cWhat\u2019s our largest risk exposure?\u201d" },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const chatEnd = useRef(null);
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [chat, busy]);

  const assets = useMemo(() =>
    Object.keys(BASE).map((name) => {
      const b = BASE[name];
      const d = failed ? FAIL[name] : { q: 0, f: 0, a: 0, r: 0, sla: 0 };
      const c = { q: clamp(b.q + d.q), f: clamp(b.f + d.f), a: clamp(b.a + d.a), r: clamp(b.r + d.r) };
      const s = health(c); const sla = clamp(b.sla + d.sla); const st = status(s);
      return { name, dom: b.dom, ...c, score: s, sla, st, slaBreach: sla < 95,
        trend: failed && (name === "Market Data" || DOWNSTREAM.includes(name)) ? "down" : b.trend };
    }), [failed]);

  const byName = Object.fromEntries(assets.map((a) => [a.name, a]));
  const ent = Math.round(assets.reduce((s, a) => s + a.score, 0) / assets.length);
  const slaAvg = Math.round(assets.reduce((s, a) => s + a.sla, 0) / assets.length);
  const critical = assets.filter((a) => a.st === "Critical").length;
  const breaches = assets.filter((a) => a.slaBreach).length;
  const healthy = assets.filter((a) => a.st === "Healthy").length;
  const aiReady = Math.round((healthy / assets.length) * 100);
  const impacted = failed ? new Set(["Market Data", ...DOWNSTREAM]) : new Set();

  const hH = [89, 90, 88, 91, 90, 92, 91, 90, 93, 91, 92, 90, 91];
  const sH = [97, 98, 97, 98, 99, 98, 97, 98, 99, 98, 98, 97, 98];
  const iH = [0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0];
  const trend = hH.map((h, i) => ({ d: `D${i + 1}`, Health: h, SLA: sH[i], Incidents: iH[i] }));
  trend.push({ d: "Now", Health: ent, SLA: slaAvg, Incidents: failed ? critical : 0 });

  function buildContext() {
    const lines = [
      `Incident active: ${failed}`,
      `Enterprise health: ${ent} (${status(ent)}). SLA compliance: ${slaAvg}%. AI readiness: ${aiReady}% (${healthy}/${assets.length} healthy). Critical incidents: ${failed ? critical : 0}.`,
      "Assets (name | domain | health | status | SLA%):",
      ...assets.map((a) => `  ${a.name} | ${a.dom} | ${a.score} | ${a.st} | ${a.sla}%`),
      "Lineage: Market Data -> Trade Data -> Portfolio Holdings -> {Risk Exposure, Performance Returns} -> AUM Data.",
      failed ? `Root cause: Market Data missing vendor feed. Affected downstream: ${DOWNSTREAM.join(", ")}. Business impact: ${IMPACTS.join("; ")}.` : "No active incident.",
      "Risk exposure rows (id|portfolio|sector|region|class|exposure_usd|var_95):",
      ...RISK.map((r) => `  ${r.id}|${r.portfolio}|${r.sector}|${r.region}|${r.asset_class}|${r.exposure_usd}|${r.var_95}`),
    ];
    return lines.join("\n");
  }

  async function ask() {
    if (!input.trim() || busy) return;
    const next = [...chat, { role: "user", content: input }];
    setChat(next); setInput(""); setBusy(true);
    const apiMessages = next.slice(1).map((m) => ({ role: m.role, content: m.content }));
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          system: "You are the Data 360 assistant for Capital Group. Answer ONLY from the live context below; be concise, cite asset names and numbers. For risk questions, reason over the risk rows.\n\n=== LIVE DATA ===\n" + buildContext(),
          messages: apiMessages,
        }),
      });
      const data = await res.json();
      const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n") || "No response.";
      setChat([...next, { role: "assistant", content: text }]);
    } catch (e) {
      setChat([...next, { role: "assistant", content: "Could not reach the model from here." }]);
    }
    setBusy(false);
  }

  const KPI = ({ icon, label, value, sub, tone = "slate" }) => (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex items-center gap-2 text-slate-400 text-[11px] uppercase tracking-widest">{icon}{label}</div>
      <div className={`mt-2 font-mono text-3xl font-semibold text-${tone}-400`}>{value}</div>
      <div className="mt-1 text-xs text-slate-500">{sub}</div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-5 py-6" style={{ fontFamily: "ui-sans-serif, system-ui" }}>
      <div className="mx-auto max-w-6xl">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2 text-cyan-400">
              <Radio size={18} /><span className="font-mono text-xs tracking-[0.3em] uppercase">Data 360 · MVP</span>
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Single Pane of Glass</h1>
            <p className="text-sm text-slate-400">Capital Group · Foundational Data Excellence</p>
          </div>
          {!failed ? (
            <button onClick={() => setFailed(true)} className="flex items-center gap-2 rounded-lg bg-red-500/15 px-4 py-2 text-sm font-medium text-red-300 border border-red-500/40 hover:bg-red-500/25 transition">
              <AlertTriangle size={16} /> Trigger Market Data Failure
            </button>
          ) : (
            <button onClick={() => setFailed(false)} className="flex items-center gap-2 rounded-lg bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25 transition">
              <RotateCcw size={16} /> Run Recovery
            </button>
          )}
        </div>

        {/* Chatbot (top) */}
        <div className="mt-4 rounded-xl border border-cyan-500/25 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2 text-cyan-300">
            <Bot size={16} /><h2 className="text-sm font-semibold uppercase tracking-widest">Data Assistant</h2>
            <span className="text-[10px] text-slate-500">grounded on live data · reacts to incidents</span>
          </div>
          <div className="mt-3 max-h-44 space-y-2 overflow-y-auto pr-1">
            {chat.map((m, i) => (
              <div key={i} className={m.role === "user" ? "text-right" : ""}>
                <span className={`inline-block max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-1.5 text-sm ${m.role === "user" ? "bg-cyan-500/15 text-cyan-100" : "bg-slate-800 text-slate-200"}`}>{m.content}</span>
              </div>
            ))}
            {busy && <div className="text-xs text-slate-500">thinking…</div>}
            <div ref={chatEnd} />
          </div>
          <div className="mt-3 flex gap-2">
            <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && ask()}
              placeholder="Ask: What's our largest risk exposure? Which assets are unhealthy right now?"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-500" />
            <button onClick={ask} disabled={busy} className="rounded-lg bg-cyan-500/20 px-3 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/30 disabled:opacity-40"><Send size={16} /></button>
          </div>
        </div>

        {/* Status banner */}
        <div className={`mt-4 flex items-center gap-3 rounded-lg border px-4 py-2.5 text-sm ${failed ? "border-red-500/40 bg-red-500/10 text-red-200" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"}`}>
          <span className={`h-2 w-2 rounded-full ${failed ? "bg-red-400 animate-pulse" : "bg-emerald-400"}`} />
          {failed ? "Incident active — Market Data vendor feed missing. Impact propagating downstream." : "All critical data assets nominal. Lineage healthy."}
        </div>

        {/* KPIs */}
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <KPI icon={<Activity size={13} />} label="Enterprise Health" value={ent} sub={status(ent)} tone={SK[status(ent)].txt.split("-")[1]} />
          <KPI icon={<ShieldCheck size={13} />} label="SLA Compliance" value={`${slaAvg}%`} sub={`${breaches} breach${breaches !== 1 ? "es" : ""}`} tone={slaAvg >= 97 ? "emerald" : breaches ? "red" : "amber"} />
          <KPI icon={<AlertTriangle size={13} />} label="Critical Incidents" value={failed ? critical : 0} sub={failed ? "Active" : "None"} tone={failed ? "red" : "emerald"} />
          <KPI icon={<Cpu size={13} />} label="AI Readiness" value={`${aiReady}%`} sub={`${healthy} of ${assets.length} healthy`} tone={aiReady >= 80 ? "emerald" : aiReady >= 50 ? "amber" : "red"} />
        </div>

        {/* Table + Lineage */}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-widest text-slate-400">Asset Health</h2>
            <div className="mt-3 space-y-1.5">
              <div className="grid grid-cols-12 px-2 text-[10px] uppercase tracking-wider text-slate-500">
                <div className="col-span-5">Asset</div><div className="col-span-3 text-center">Health</div><div className="col-span-3">SLA</div><div className="col-span-1 text-right">Trend</div>
              </div>
              {assets.map((a) => {
                const k = SK[a.st];
                return (
                  <div key={a.name} className={`grid grid-cols-12 items-center rounded-lg border px-2 py-2 ${k.bd} ${k.bg}`}>
                    <div className="col-span-5"><div className="text-sm font-medium">{a.name}</div><div className="text-[10px] uppercase tracking-wide text-slate-500">{a.dom}</div></div>
                    <div className="col-span-3 text-center"><span className={`font-mono text-lg font-semibold ${k.txt}`}>{a.score}</span></div>
                    <div className="col-span-3 flex items-center gap-1.5"><span className={`h-1.5 w-1.5 rounded-full ${k.dot}`} /><span className={`text-xs ${k.txt}`}>{a.st}</span><span className="font-mono text-[10px] text-slate-500">{a.sla}%</span></div>
                    <div className="col-span-1 flex justify-end"><TrendIcon t={a.trend} /></div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-[10px] text-slate-500">Health = 40% Quality · 30% Freshness · 20% Availability · 10% Reliability</p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-widest text-slate-400">Business Lineage</h2>
            <svg viewBox="0 0 600 460" className="mt-2 w-full">
              <defs>
                <marker id="ar" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#475569" /></marker>
                <marker id="arR" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#dc2626" /></marker>
              </defs>
              {LINEAGE.map(([f, t], i) => {
                const hot = impacted.has(f) && impacted.has(t);
                return <line key={i} x1={cx(f)} y1={bot(f)} x2={cx(t)} y2={top(t)} stroke={hot ? "#dc2626" : "#475569"} strokeWidth={hot ? 2.5 : 1.5} markerEnd={hot ? "url(#arR)" : "url(#ar)"} className={hot ? "animate-pulse" : ""} />;
              })}
              {assets.map((a) => {
                const [x, y] = POS[a.name]; const k = SK[a.st]; const hot = impacted.has(a.name);
                return (
                  <g key={a.name}>
                    <rect x={x} y={y} width="150" height="50" rx="9" fill="#0f172a" stroke={hot ? "#dc2626" : k.stroke} strokeWidth={hot ? 2.5 : 1.5} className={hot ? "animate-pulse" : ""} />
                    <circle cx={x + 14} cy={y + 17} r="4" fill={k.hex} />
                    <text x={x + 26} y={y + 21} fill="#e2e8f0" fontSize="12" fontWeight="600">{a.name}</text>
                    <text x={x + 14} y={y + 38} fill={k.hex} fontSize="13" fontWeight="700" fontFamily="monospace">{a.score}</text>
                    <text x={x + 50} y={y + 38} fill="#64748b" fontSize="10">{a.st}</text>
                    {hot && a.name === "Market Data" && <text x={x + 130} y={y + 21} fill="#f87171" fontSize="14" fontWeight="700">!</text>}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Incident panel */}
        {failed && (
          <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/5 p-4">
            <div className="flex items-center gap-2 text-red-300"><AlertTriangle size={16} /><h2 className="text-sm font-semibold uppercase tracking-widest">Incident · Root Cause Analysis</h2></div>
            <div className="mt-3 grid gap-4 md:grid-cols-3">
              <div><div className="text-[10px] uppercase tracking-wider text-slate-500">Root Cause</div><div className="mt-1 text-sm text-slate-200">Market Data — <span className="text-red-300">missing vendor feed</span></div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-slate-500">Affected Assets ({DOWNSTREAM.length})</div><div className="mt-1 flex flex-wrap gap-1.5">{DOWNSTREAM.map((n) => (<span key={n} className={`rounded border px-2 py-0.5 text-[11px] ${SK[byName[n].st].bd} ${SK[byName[n].st].txt}`}>{n}</span>))}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-slate-500">Business Impact</div><ul className="mt-1 space-y-1">{IMPACTS.map((t) => (<li key={t} className="flex items-center gap-1.5 text-sm text-slate-300"><span className="h-1 w-1 rounded-full bg-red-400" />{t}</li>))}</ul></div>
            </div>
          </div>
        )}

        {/* Trend */}
        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2 text-slate-400"><Zap size={14} /><h2 className="text-sm font-semibold uppercase tracking-widest">Health · SLA · Incident Trend</h2></div>
          <div className="mt-3 h-56 w-full">
            <ResponsiveContainer>
              <ComposedChart data={trend} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="#1e293b" vertical={false} />
                <XAxis dataKey="d" tick={{ fill: "#64748b", fontSize: 10 }} axisLine={{ stroke: "#1e293b" }} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fill: "#64748b", fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="Incidents" fill="#ef4444" barSize={14} radius={[3, 3, 0, 0]} />
                <Line type="monotone" dataKey="Health" stroke="#22d3ee" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="SLA" stroke="#34d399" strokeWidth={2} dot={false} strokeDasharray="4 3" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <p className="mt-4 text-center text-[10px] text-slate-600">Trigger the failure → health drops, SLA breaches, lineage highlights impact, AI readiness falls. Ask the assistant about it, then run recovery.</p>
      </div>
    </div>
  );
}
