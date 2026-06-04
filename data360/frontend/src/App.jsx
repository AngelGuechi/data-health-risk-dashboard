import React, { useState, useEffect, useRef } from "react";
import {
  ComposedChart, Line, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import {
  Activity, AlertTriangle, ShieldCheck, Zap, TrendingUp, TrendingDown, Minus,
  Cpu, RotateCcw, Radio, Send, Bot, Upload, X, Database, ChevronRight,
} from "lucide-react";
import { api } from "./api.js";

const SK = {
  Healthy: { txt: "text-emerald-400", bg: "bg-emerald-500/10", bd: "border-emerald-500/30", dot: "bg-emerald-400", hex: "#34d399", stroke: "#059669" },
  Warning: { txt: "text-amber-400", bg: "bg-amber-500/10", bd: "border-amber-500/30", dot: "bg-amber-400", hex: "#fbbf24", stroke: "#d97706" },
  Critical: { txt: "text-red-400", bg: "bg-red-500/10", bd: "border-red-500/40", dot: "bg-red-400", hex: "#f87171", stroke: "#dc2626" },
};
const POS = {
  "Market Data": [225, 15], "Trade Data": [225, 105], "Portfolio Holdings": [225, 195],
  "Risk Exposure": [95, 295], "Performance Returns": [355, 295], "AUM Data": [225, 390],
};
const cx = (n) => POS[n][0] + 75, top = (n) => POS[n][1], bot = (n) => POS[n][1] + 50;
const status = (s) => (s >= 90 ? "Healthy" : s >= 80 ? "Warning" : "Critical");
const TrendIcon = ({ t }) =>
  t === "up" ? <TrendingUp size={15} className="text-emerald-400" /> :
  t === "down" ? <TrendingDown size={15} className="text-red-400" /> :
  <Minus size={15} className="text-slate-500" />;

export default function App() {
  const [data, setData] = useState(null);
  const [lineage, setLineage] = useState(null);
  const [trend, setTrend] = useState([]);
  const [chat, setChat] = useState([{ role: "assistant", content: "Ask me about asset health, SLA, lineage impact, or risk exposure." }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const chatEnd = useRef(null);
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState(null);
  const [drawer, setDrawer] = useState(null); // { asset, datasets:[], active, data }

  const refresh = async () => {
    setData(await api.assets());
    setLineage(await api.lineage());
    const t = await api.trends();
    setTrend(t.points.map((p) => ({ d: p.d, Health: p.health, SLA: p.sla, Incidents: p.incidents })));
  };
  useEffect(() => { refresh(); }, []);
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [chat]);

  const toggle = async (fn) => { await fn(); await refresh(); };

  const send = async () => {
    if (!input.trim() || busy) return;
    const next = [...chat, { role: "user", content: input }];
    setChat(next); setInput(""); setBusy(true);
    try {
      const r = await api.chat(next.filter((m) => m.role !== "assistant" || m !== chat[0]));
      setChat([...next, { role: "assistant", content: r.reply || r.detail || "No response." }]);
    } catch {
      setChat([...next, { role: "assistant", content: "Backend unreachable. Is the API running on :8000?" }]);
    }
    setBusy(false);
  };

  const onUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setUploadMsg(null);
    try {
      const r = await api.uploadDataset(file);
      setUploadMsg(r.message || r.detail || "Uploaded.");
      await refresh();
    } catch {
      setUploadMsg("Upload failed. Is the API running on :8000?");
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    setTimeout(() => setUploadMsg(null), 6000);
  };

  const openAsset = async (asset) => {
    const keys = asset.datasets || [];
    setDrawer({ asset: asset.name, datasets: keys, active: keys[0], data: null });
    if (keys[0]) {
      const d = await api.dataset(keys[0]);
      setDrawer((prev) => (prev && prev.asset === asset.name ? { ...prev, data: d } : prev));
    }
  };

  const switchDataset = async (key) => {
    setDrawer((prev) => ({ ...prev, active: key, data: null }));
    const d = await api.dataset(key);
    setDrawer((prev) => (prev && prev.active === key ? { ...prev, data: d } : prev));
  };

  if (!data) return <div className="min-h-screen bg-slate-950 text-slate-400 grid place-items-center">Loading…</div>;
  const failed = data.incident_active;
  const impacted = new Set((lineage?.nodes || []).filter((n) => n.impacted).map((n) => n.name));

  const KPI = ({ icon, label, value, sub, tone }) => (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex items-center gap-2 text-slate-400 text-[11px] uppercase tracking-widest">{icon}{label}</div>
      <div className={`mt-2 font-mono text-3xl font-semibold text-${tone}-400`}>{value}</div>
      <div className="mt-1 text-xs text-slate-500">{sub}</div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-5 py-6">
      <div className="mx-auto max-w-6xl">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2 text-cyan-400">
              <Radio size={18} /><span className="font-mono text-xs tracking-[0.3em] uppercase">Data 360</span>
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Single Pane of Glass</h1>
            <p className="text-sm text-slate-400">Capital Group · Foundational Data Excellence</p>
          </div>
          <div className="flex items-center gap-2">
            <input ref={fileRef} type="file" accept=".json,.csv" onChange={onUpload} className="hidden" />
            <button onClick={() => fileRef.current?.click()} disabled={uploading}
              className="flex items-center gap-2 rounded-lg bg-cyan-500/15 px-4 py-2 text-sm font-medium text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/25 transition disabled:opacity-50">
              <Upload size={16} /> {uploading ? "Analyzing…" : "Add Dataset"}
            </button>
            {!failed ? (
              <button onClick={() => toggle(api.simulate)} className="flex items-center gap-2 rounded-lg bg-red-500/15 px-4 py-2 text-sm font-medium text-red-300 border border-red-500/40 hover:bg-red-500/25 transition">
                <AlertTriangle size={16} /> Trigger Market Data Failure
              </button>
            ) : (
              <button onClick={() => toggle(api.recover)} className="flex items-center gap-2 rounded-lg bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25 transition">
                <RotateCcw size={16} /> Run Recovery
              </button>
            )}
          </div>
        </div>

        {/* Upload result toast */}
        {uploadMsg && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-4 py-2 text-sm text-cyan-200">
            <Database size={15} /> {uploadMsg}
          </div>
        )}

        {/* Chatbot */}
        <div className="mt-4 rounded-xl border border-cyan-500/20 bg-slate-900/60 p-4">
          <div className="flex items-center gap-2 text-cyan-300"><Bot size={16} /><h2 className="text-sm font-semibold uppercase tracking-widest">Data Assistant</h2><span className="text-[10px] text-slate-500">OpenAI · grounded on live data</span></div>
          <div className="mt-3 max-h-44 space-y-2 overflow-y-auto pr-1">
            {chat.map((m, i) => (
              <div key={i} className={`text-sm ${m.role === "user" ? "text-right" : ""}`}>
                <span className={`inline-block rounded-lg px-3 py-1.5 ${m.role === "user" ? "bg-cyan-500/15 text-cyan-100" : "bg-slate-800 text-slate-200"}`}>{m.content}</span>
              </div>
            ))}
            {busy && <div className="text-xs text-slate-500">thinking…</div>}
            <div ref={chatEnd} />
          </div>
          <div className="mt-3 flex gap-2">
            <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
              placeholder="e.g. What's our largest risk exposure? Which assets are unhealthy?"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-500" />
            <button onClick={send} disabled={busy} className="rounded-lg bg-cyan-500/20 px-3 text-cyan-200 border border-cyan-500/40 hover:bg-cyan-500/30 disabled:opacity-40"><Send size={16} /></button>
          </div>
        </div>

        {/* Status banner */}
        <div className={`mt-4 flex items-center gap-3 rounded-lg border px-4 py-2.5 text-sm ${failed ? "border-red-500/40 bg-red-500/10 text-red-200" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"}`}>
          <span className={`h-2 w-2 rounded-full ${failed ? "bg-red-400 animate-pulse" : "bg-emerald-400"}`} />
          {failed ? "Incident active — Market Data vendor feed missing. Impact propagating downstream." : "All critical data assets nominal."}
        </div>

        {/* KPIs */}
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <KPI icon={<Activity size={13} />} label="Enterprise Health" value={data.enterprise_health} sub={status(data.enterprise_health)} tone={SK[status(data.enterprise_health)].txt.split("-")[1]} />
          <KPI icon={<ShieldCheck size={13} />} label="SLA Compliance" value={`${data.sla_compliance}%`} sub={`${data.assets.filter((a) => a.sla_breach).length} breaches`} tone={data.sla_compliance >= 97 ? "emerald" : "amber"} />
          <KPI icon={<AlertTriangle size={13} />} label="Critical Incidents" value={data.critical_incidents} sub={failed ? "Active" : "None"} tone={data.critical_incidents ? "red" : "emerald"} />
          <KPI icon={<Cpu size={13} />} label="AI Readiness" value={`${data.ai_readiness}%`} sub={`${data.assets.filter((a) => a.status === "Healthy").length} of ${data.assets.length} healthy`} tone={data.ai_readiness >= 80 ? "emerald" : data.ai_readiness >= 50 ? "amber" : "red"} />
        </div>

        {/* Table + Lineage */}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-widest text-slate-400">Asset Health</h2>
            <div className="mt-3 space-y-1.5">
              {data.assets.map((a) => {
                const k = SK[a.status];
                const extra = (a.uploaded_datasets || []).length;
                return (
                  <button key={a.name} onClick={() => openAsset(a)}
                    className={`grid w-full grid-cols-12 items-center rounded-lg border px-2 py-2 text-left transition hover:brightness-125 ${k.bd} ${k.bg}`}>
                    <div className="col-span-5">
                      <div className="flex items-center gap-1.5 text-sm font-medium">
                        {a.name}
                        {extra > 0 && <span className="rounded bg-cyan-500/20 px-1 text-[9px] font-semibold text-cyan-300">+{extra}</span>}
                      </div>
                      <div className="text-[10px] uppercase tracking-wide text-slate-500">{a.domain}</div>
                    </div>
                    <div className="col-span-3 text-center"><span className={`font-mono text-lg font-semibold ${k.txt}`}>{a.health_score}</span></div>
                    <div className="col-span-3 flex items-center gap-1.5"><span className={`h-1.5 w-1.5 rounded-full ${k.dot}`} /><span className={`text-xs ${k.txt}`}>{a.status}</span><span className="font-mono text-[10px] text-slate-500">{a.sla_compliance}%</span></div>
                    <div className="col-span-1 flex items-center justify-end gap-1"><TrendIcon t={a.trend} /><ChevronRight size={13} className="text-slate-600" /></div>
                  </button>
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
              {(lineage?.edges || []).map((e, i) => (
                <line key={i} x1={cx(e.from)} y1={bot(e.from)} x2={cx(e.to)} y2={top(e.to)}
                  stroke={e.impacted ? "#dc2626" : "#475569"} strokeWidth={e.impacted ? 2.5 : 1.5}
                  markerEnd={e.impacted ? "url(#arR)" : "url(#ar)"} className={e.impacted ? "animate-pulse" : ""} />
              ))}
              {data.assets.map((a) => {
                const [x, y] = POS[a.name]; const k = SK[a.status]; const hot = impacted.has(a.name);
                return (
                  <g key={a.name}>
                    <rect x={x} y={y} width="150" height="50" rx="9" fill="#0f172a" stroke={hot ? "#dc2626" : k.stroke} strokeWidth={hot ? 2.5 : 1.5} className={hot ? "animate-pulse" : ""} />
                    <circle cx={x + 14} cy={y + 17} r="4" fill={k.hex} />
                    <text x={x + 26} y={y + 21} fill="#e2e8f0" fontSize="12" fontWeight="600">{a.name}</text>
                    <text x={x + 14} y={y + 38} fill={k.hex} fontSize="13" fontWeight="700" fontFamily="monospace">{a.health_score}</text>
                    <text x={x + 50} y={y + 38} fill="#64748b" fontSize="10">{a.status}</text>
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
              <div><div className="text-[10px] uppercase tracking-wider text-slate-500">Affected Assets</div><div className="mt-1 flex flex-wrap gap-1.5">{data.assets.filter((a) => a.name !== "Market Data" && impacted.has(a.name)).map((a) => (<span key={a.name} className={`rounded border px-2 py-0.5 text-[11px] ${SK[a.status].bd} ${SK[a.status].txt}`}>{a.name}</span>))}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-slate-500">Business Impact</div><ul className="mt-1 space-y-1">{["Executive AUM Dashboard Delayed", "Risk Reports Inaccurate", "Performance Attribution Stale"].map((t) => (<li key={t} className="flex items-center gap-1.5 text-sm text-slate-300"><span className="h-1 w-1 rounded-full bg-red-400" />{t}</li>))}</ul></div>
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
      </div>

      {/* Asset drilldown drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={() => setDrawer(null)}>
          <div className="h-full w-full max-w-2xl overflow-y-auto border-l border-slate-800 bg-slate-950 p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-cyan-300"><Database size={18} /><h2 className="text-lg font-semibold text-slate-100">{drawer.asset}</h2></div>
              <button onClick={() => setDrawer(null)} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"><X size={18} /></button>
            </div>

            {/* dataset tabs */}
            <div className="mt-3 flex flex-wrap gap-2">
              {drawer.datasets.map((key) => (
                <button key={key} onClick={() => switchDataset(key)}
                  className={`rounded-lg border px-3 py-1 text-xs font-mono transition ${drawer.active === key ? "border-cyan-500/50 bg-cyan-500/15 text-cyan-200" : "border-slate-700 text-slate-400 hover:bg-slate-800"}`}>
                  {key}
                </button>
              ))}
            </div>

            {!drawer.data ? (
              <div className="mt-6 text-sm text-slate-500">Loading dataset…</div>
            ) : (
              <>
                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                  <span className="font-mono">{drawer.data.row_count} rows</span>
                  {drawer.data.uploaded && <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-cyan-300">uploaded · analyzed</span>}
                  {!drawer.data.uploaded && <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-400">built-in</span>}
                </div>

                {drawer.data.analysis && (
                  <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                    <div className="text-[10px] uppercase tracking-widest text-slate-500">Agent Analysis</div>
                    <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                      {[["Quality", drawer.data.analysis.quality], ["Freshness", drawer.data.analysis.freshness], ["Availability", drawer.data.analysis.availability], ["Reliability", drawer.data.analysis.reliability]].map(([lbl, v]) => (
                        <div key={lbl}><div className={`font-mono text-xl font-semibold ${v >= 90 ? "text-emerald-400" : v >= 80 ? "text-amber-400" : "text-red-400"}`}>{v}</div><div className="text-[10px] text-slate-500">{lbl}</div></div>
                      ))}
                    </div>
                    {drawer.data.analysis.notes?.length > 0 && (
                      <ul className="mt-3 space-y-1">
                        {drawer.data.analysis.notes.map((nte, i) => (<li key={i} className="flex items-start gap-1.5 text-xs text-slate-400"><span className="mt-1.5 h-1 w-1 rounded-full bg-cyan-400" />{nte}</li>))}
                      </ul>
                    )}
                  </div>
                )}

                {/* data table */}
                <div className="mt-4 overflow-x-auto rounded-xl border border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900 text-slate-400">
                      <tr>{Object.keys(drawer.data.rows[0] || {}).map((c) => (<th key={c} className="whitespace-nowrap px-3 py-2 font-medium">{c}</th>))}</tr>
                    </thead>
                    <tbody>
                      {drawer.data.rows.slice(0, 50).map((row, i) => (
                        <tr key={i} className="border-t border-slate-800/60 text-slate-300">
                          {Object.keys(drawer.data.rows[0] || {}).map((c) => (<td key={c} className="whitespace-nowrap px-3 py-1.5 font-mono">{String(row[c])}</td>))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {drawer.data.row_count > 50 && <div className="mt-2 text-[10px] text-slate-600">Showing first 50 of {drawer.data.row_count} rows.</div>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
