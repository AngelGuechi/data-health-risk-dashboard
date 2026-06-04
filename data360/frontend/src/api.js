const BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";
const j = (r) => r.json();
export const api = {
  assets: () => fetch(`${BASE}/api/assets`).then(j),
  lineage: () => fetch(`${BASE}/api/lineage`).then(j),
  trends: () => fetch(`${BASE}/api/trends`).then(j),
  simulate: () => fetch(`${BASE}/api/incident/simulate`, { method: "POST" }).then(j),
  recover: () => fetch(`${BASE}/api/incident/recover`, { method: "POST" }).then(j),
  riskExposure: (params) =>
    fetch(`${BASE}/api/risk-exposure?${new URLSearchParams(params)}`).then(j),
  chat: (messages) =>
    fetch(`${BASE}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
    }).then(j),
  dataset: (name, limit = 50) =>
    fetch(`${BASE}/api/datasets/${encodeURIComponent(name)}?limit=${limit}`).then(j),
  uploadDataset: (file, name) => {
    const fd = new FormData();
    fd.append("file", file);
    if (name) fd.append("name", name);
    return fetch(`${BASE}/api/datasets/upload`, { method: "POST", body: fd }).then(j);
  },
};
