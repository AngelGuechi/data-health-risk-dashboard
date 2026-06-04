"""
Data 360 — FastAPI backend
Serves asset health, lineage, trends, the six datasets, a risk-exposure
search API, and a /chat endpoint backed by OpenAI.
"""
import csv, io, json, os, re
from datetime import date, datetime
from pathlib import Path
from typing import Optional
from fastapi import FastAPI, Query, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# Use the OS (Windows) certificate store for TLS so requests work behind a
# corporate proxy that injects its own root CA. Must run before any HTTPS call.
try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass

# Load backend/.env so OPENAI_API_KEY / OPENAI_MODEL are available via os.getenv.
try:
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).parent / ".env")
except ImportError:
    pass

DATA = Path(__file__).parent / "data"
app = FastAPI(title="Data 360 API", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

# ---- in-memory state (incident simulation) ----
STATE = {"failed": False}

# ---- health model: 40% Quality, 30% Freshness, 20% Availability, 10% Reliability ----
W = {"q": 0.40, "f": 0.30, "a": 0.20, "r": 0.10}
BASE = {
    "Market Data":         {"q": 93, "f": 92, "a": 90, "r": 90, "sla": 99, "trend": "up",   "dom": "Reference"},
    "Trade Data":          {"q": 86, "f": 88, "a": 92, "r": 90, "sla": 96, "trend": "down", "dom": "Transactions"},
    "Portfolio Holdings":  {"q": 96, "f": 95, "a": 94, "r": 92, "sla": 99, "trend": "up",   "dom": "Positions"},
    "Risk Exposure":       {"q": 90, "f": 89, "a": 91, "r": 92, "sla": 98, "trend": "flat", "dom": "Risk"},
    "Performance Returns": {"q": 85, "f": 88, "a": 89, "r": 88, "sla": 95, "trend": "down", "dom": "Performance"},
    "AUM Data":            {"q": 99, "f": 98, "a": 97, "r": 96, "sla": 99, "trend": "up",   "dom": "Reporting"},
}
FAIL = {
    "Market Data":         {"q": -38, "f": -72, "a": -60, "r": 0,  "sla": -39},
    "Trade Data":          {"q": -10, "f": -25, "a": -3,  "r": -2, "sla": -8},
    "Portfolio Holdings":  {"q": -8,  "f": -22, "a": -3,  "r": -2, "sla": -7},
    "Risk Exposure":       {"q": -22, "f": -24, "a": -4,  "r": -3, "sla": -11},
    "Performance Returns": {"q": -10, "f": -22, "a": -4,  "r": -2, "sla": -8},
    "AUM Data":            {"q": -7,  "f": -26, "a": -11, "r": -2, "sla": -10},
}
LINEAGE = [
    ("Market Data", "Trade Data"), ("Trade Data", "Portfolio Holdings"),
    ("Portfolio Holdings", "Risk Exposure"), ("Portfolio Holdings", "Performance Returns"),
    ("Risk Exposure", "AUM Data"), ("Performance Returns", "AUM Data"),
]
DOWNSTREAM = ["Trade Data", "Portfolio Holdings", "Risk Exposure", "Performance Returns", "AUM Data"]
DATASET_FILE = {
    "market_data": "market_data.json", "trade_data": "trade_data.json",
    "portfolio_holdings": "portfolio_holdings.json", "risk_exposure": "risk_exposure.json",
    "performance_returns": "performance_returns.json", "aum_data": "aum_data.json",
}

# Maps each monitored asset to the dataset key whose rows back it (for drill-in).
ASSET_DATASET = {
    "Market Data": "market_data", "Trade Data": "trade_data",
    "Portfolio Holdings": "portfolio_holdings", "Risk Exposure": "risk_exposure",
    "Performance Returns": "performance_returns", "AUM Data": "aum_data",
}

# Registry of user-uploaded datasets. Persisted to data/_uploads.json so additions
# survive a server restart. Each entry: {dataset, file, asset, domain, analysis, rows, uploaded_at}.
REGISTRY_FILE = DATA / "_uploads.json"

# Keyword signatures used by the rule-based agent to categorize an upload into the
# correct existing domain/asset.
DOMAIN_SIGNATURES = [
    ("Risk Exposure",       "Risk",         ["var", "exposure", "risk", "stress", "drawdown", "volatility"]),
    ("Trade Data",          "Transactions", ["trade", "order", "fill", "buy", "sell", "settlement", "counterparty"]),
    ("Portfolio Holdings",  "Positions",    ["holding", "position", "weight", "portfolio", "allocation", "shares"]),
    ("Performance Returns", "Performance",  ["return", "performance", "benchmark", "alpha", "attribution", "yield"]),
    ("AUM Data",            "Reporting",    ["aum", "assets_under", "nav", "fund_size", "report"]),
    ("Market Data",         "Reference",    ["price", "instrument", "ticker", "quote", "currency", "market", "as_of"]),
]


def clamp(v):
    return max(0, min(100, v))


def status(s):
    return "Healthy" if s >= 90 else "Warning" if s >= 80 else "Critical"


def load(name):
    """Load rows for any dataset, whether a built-in or an uploaded one."""
    if name in DATASET_FILE:
        return json.loads((DATA / DATASET_FILE[name]).read_text())
    for entry in load_registry():
        if entry["dataset"] == name:
            return json.loads((DATA / entry["file"]).read_text())
    raise KeyError(name)


def all_dataset_keys():
    return list(DATASET_FILE) + [e["dataset"] for e in load_registry()]


# --------------------- uploaded-dataset registry ---------------------
def load_registry():
    if REGISTRY_FILE.exists():
        try:
            return json.loads(REGISTRY_FILE.read_text())
        except json.JSONDecodeError:
            return []
    return []


def save_registry(entries):
    REGISTRY_FILE.write_text(json.dumps(entries, indent=2, default=str))


# --------------------- the analyzer agent ---------------------
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}")


def _parse_date(v):
    try:
        return datetime.fromisoformat(str(v)[:19].replace("Z", "")).date()
    except (ValueError, TypeError):
        return None


def categorize(columns, sample_text):
    """Pick the best-matching existing domain/asset from column + content signals."""
    cols = " ".join(columns).lower()
    blob = (cols + " " + sample_text).lower()
    best, best_score = None, 0
    for asset, domain, keys in DOMAIN_SIGNATURES:
        score = sum(2 for k in keys if k in cols) + sum(1 for k in keys if k in blob)
        if score > best_score:
            best, best_score = (asset, domain), score
    return best if best else ("Market Data", "Reference")


def analyze_rows(rows):
    """Rule-based health analysis. Returns metrics on a 0-100 scale + a summary."""
    if not rows:
        return {"quality": 0, "freshness": 0, "availability": 0, "reliability": 0,
                "row_count": 0, "columns": [], "summary": "Empty dataset — no rows to analyze.",
                "notes": ["No rows present."]}

    columns = sorted({k for r in rows for k in r.keys()})
    n, ncols = len(rows), max(1, len(columns))
    notes = []

    # Quality: completeness (non-null cells) blended with type consistency per column.
    filled = sum(1 for r in rows for c in columns if r.get(c) not in (None, "", []))
    completeness = filled / (n * ncols)
    consistent_cols = 0
    for c in columns:
        types = {type(r[c]).__name__ for r in rows if r.get(c) not in (None, "")}
        if len(types) <= 1:
            consistent_cols += 1
    consistency = consistent_cols / ncols
    quality = round((completeness * 0.6 + consistency * 0.4) * 100)
    if completeness < 0.95:
        notes.append(f"{round((1 - completeness) * 100)}% of cells are missing/empty.")

    # Freshness: newest date-like value across the data vs today.
    dates = [d for r in rows for v in r.values() if (d := _parse_date(v))]
    if dates:
        age = (date.today() - max(dates)).days
        freshness = clamp(round(100 - max(0, age) * 3))
        notes.append(f"Most recent record is {age} day(s) old.")
    else:
        freshness = 80
        notes.append("No date column detected; freshness estimated.")

    # Availability: share of rows that carry an identifier-ish key (id/key/code/symbol).
    id_cols = [c for c in columns if re.search(r"\b(id|key|code|symbol|ticker)\b", c.lower())]
    if id_cols:
        idc = id_cols[0]
        with_id = sum(1 for r in rows if r.get(idc) not in (None, "", []))
        availability = round(with_id / n * 100)
    else:
        availability = round(completeness * 100)

    # Reliability: uniqueness of the identifier (low duplication = reliable).
    if id_cols:
        vals = [str(r.get(id_cols[0])) for r in rows]
        uniqueness = len(set(vals)) / n
        reliability = round(uniqueness * 100)
        if uniqueness < 1:
            notes.append(f"{n - len(set(vals))} duplicate identifier(s) found.")
    else:
        reliability = quality

    summary = (f"{n} rows · {ncols} columns. "
               f"Quality {quality}, Freshness {freshness}, "
               f"Availability {availability}, Reliability {reliability}.")
    return {"quality": quality, "freshness": freshness, "availability": availability,
            "reliability": reliability, "row_count": n, "columns": columns,
            "summary": summary, "notes": notes}


def uploads_by_asset():
    """Group uploaded-dataset analyses by the asset they were categorized into."""
    grouped = {}
    for e in load_registry():
        grouped.setdefault(e["asset"], []).append(e)
    return grouped


def compute_assets():
    failed = STATE["failed"]
    grouped = uploads_by_asset()
    out = []
    for name, b in BASE.items():
        d = FAIL[name] if failed else {"q": 0, "f": 0, "a": 0, "r": 0, "sla": 0}
        c = {k: clamp(b[k] + d[k]) for k in ("q", "f", "a", "r")}

        # Blend in analyzer metrics from any datasets categorized into this asset.
        ups = grouped.get(name, [])
        contributing = []
        if ups:
            metric_map = {"q": "quality", "f": "freshness", "a": "availability", "r": "reliability"}
            for short, full in metric_map.items():
                vals = [c[short]] + [u["analysis"][full] for u in ups]
                c[short] = clamp(round(sum(vals) / len(vals)))
            contributing = [u["dataset"] for u in ups]

        score = round(c["q"] * W["q"] + c["f"] * W["f"] + c["a"] * W["a"] + c["r"] * W["r"])
        sla = clamp(b["sla"] + d["sla"])
        out.append({
            "name": name, "domain": b["dom"], "quality": c["q"], "freshness": c["f"],
            "availability": c["a"], "reliability": c["r"], "health_score": score,
            "status": status(score), "sla_compliance": sla, "sla_breach": sla < 95,
            "trend": "down" if failed and name in (["Market Data"] + DOWNSTREAM) else b["trend"],
            "datasets": [ASSET_DATASET[name]] + contributing,
            "uploaded_datasets": contributing,
        })
    return out


# ----------------------------- endpoints -----------------------------
@app.get("/api/assets")
def assets():
    a = compute_assets()
    healthy = [x for x in a if x["status"] == "Healthy"]
    return {
        "assets": a,
        "enterprise_health": round(sum(x["health_score"] for x in a) / len(a)),
        "sla_compliance": round(sum(x["sla_compliance"] for x in a) / len(a)),
        "critical_incidents": sum(1 for x in a if x["status"] == "Critical"),
        "ai_readiness": round(len(healthy) / len(a) * 100),
        "incident_active": STATE["failed"],
    }


@app.get("/api/assets/{name}")
def asset(name: str):
    for a in compute_assets():
        if a["name"].lower() == name.lower():
            return a
    raise HTTPException(404, "asset not found")


@app.get("/api/lineage")
def lineage():
    failed = STATE["failed"]
    impacted = set(["Market Data"] + DOWNSTREAM) if failed else set()
    return {"edges": [{"from": f, "to": t, "impacted": f in impacted and t in impacted} for f, t in LINEAGE],
            "nodes": [{"name": a["name"], "status": a["status"], "score": a["health_score"],
                       "impacted": a["name"] in impacted} for a in compute_assets()]}


@app.get("/api/trends")
def trends():
    a = assets()
    hist_h = [89, 90, 88, 91, 90, 92, 91, 90, 93, 91, 92, 90, 91]
    hist_s = [97, 98, 97, 98, 99, 98, 97, 98, 99, 98, 98, 97, 98]
    hist_i = [0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]
    pts = [{"d": f"D{i+1}", "health": h, "sla": hist_s[i], "incidents": hist_i[i]} for i, h in enumerate(hist_h)]
    pts.append({"d": "Now", "health": a["enterprise_health"], "sla": a["sla_compliance"],
                "incidents": a["critical_incidents"]})
    return {"points": pts}


@app.post("/api/incident/simulate")
def simulate():
    STATE["failed"] = True
    return {"incident_active": True, "root_cause": "Market Data — missing vendor feed",
            "affected_assets": DOWNSTREAM,
            "business_impact": ["Executive AUM Dashboard Delayed", "Risk Reports Inaccurate",
                                "Performance Attribution Stale"]}


@app.post("/api/incident/recover")
def recover():
    STATE["failed"] = False
    return {"incident_active": False}


@app.get("/api/datasets")
def list_datasets():
    """List every dataset (built-in + uploaded) with its analysis if available."""
    reg = {e["dataset"]: e for e in load_registry()}
    items = []
    for key in DATASET_FILE:
        items.append({"dataset": key, "builtin": True,
                      "asset": next((a for a, d in ASSET_DATASET.items() if d == key), None)})
    for key, e in reg.items():
        items.append({"dataset": key, "builtin": False, "asset": e["asset"],
                      "domain": e["domain"], "analysis": e["analysis"],
                      "uploaded_at": e.get("uploaded_at")})
    return {"datasets": items}


@app.get("/api/datasets/{name}")
def dataset(name: str, limit: int = 100):
    try:
        rows = load(name)
    except KeyError:
        raise HTTPException(404, f"unknown dataset. options: {all_dataset_keys()}")
    reg = next((e for e in load_registry() if e["dataset"] == name), None)
    return {"name": name, "rows": rows[:limit], "row_count": len(rows),
            "uploaded": reg is not None,
            "analysis": reg["analysis"] if reg else None,
            "asset": reg["asset"] if reg else
                     next((a for a, d in ASSET_DATASET.items() if d == name), None)}


def _slug(s):
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_") or "dataset"


@app.post("/api/datasets/upload")
async def upload_dataset(file: UploadFile = File(...), name: Optional[str] = Form(None)):
    """Upload a JSON or CSV file. The agent analyzes it, categorizes it into the
    matching domain/asset, persists it to data/, and folds it into asset health."""
    raw = (await file.read()).decode("utf-8-sig", errors="replace").strip()
    fname = (file.filename or "").lower()
    if not raw:
        raise HTTPException(400, "uploaded file is empty.")

    def parse_json(text):
        parsed = json.loads(text)
        rows = parsed.get("rows", []) if isinstance(parsed, dict) else parsed
        if not isinstance(rows, list):
            raise ValueError("JSON must be an array of objects or {\"rows\": [...]}.")
        return rows

    def parse_csv(text):
        return list(csv.DictReader(io.StringIO(text)))

    # Detect by content first (robust to .js / misnamed files), fall back to extension.
    looks_json = raw[0] in "[{"
    rows = None
    if fname.endswith(".csv"):
        try:
            rows = parse_csv(raw)
        except Exception as ex:
            raise HTTPException(400, f"could not parse CSV: {ex}")
    elif looks_json or fname.endswith((".json", ".js")):
        try:
            rows = parse_json(raw)
        except (json.JSONDecodeError, ValueError):
            try:                                  # last resort: maybe it's really CSV
                rows = parse_csv(raw)
            except Exception:
                raise HTTPException(400, "could not parse file as JSON or CSV.")
    else:
        # Unknown extension, non-JSON-looking content: try CSV, then JSON.
        try:
            rows = parse_csv(raw)
        except Exception:
            try:
                rows = parse_json(raw)
            except Exception:
                raise HTTPException(400, "could not parse file as JSON or CSV.")

    # Drop fully-empty rows (trailing CSV newlines, etc.).
    rows = [r for r in rows if any(v not in (None, "") for v in r.values())] if rows else []
    if not rows:
        raise HTTPException(400, "file contained no usable rows.")

    # Agent: categorize + analyze.
    columns = sorted({k for r in rows for k in r.keys()})
    sample_text = json.dumps(rows[:5])
    asset, domain = categorize(columns, sample_text)
    analysis = analyze_rows(rows)

    # Persist rows to a uniquely-named file in data/.
    base = _slug(name or Path(file.filename or "dataset").stem)
    dataset_key, i = base, 2
    existing = set(all_dataset_keys())
    while dataset_key in existing:
        dataset_key, i = f"{base}_{i}", i + 1
    out_file = f"upload_{dataset_key}.json"
    (DATA / out_file).write_text(json.dumps(rows, indent=2, default=str))

    entry = {"dataset": dataset_key, "file": out_file, "asset": asset, "domain": domain,
             "analysis": analysis, "row_count": len(rows),
             "uploaded_at": datetime.now().isoformat(timespec="seconds"),
             "original_filename": file.filename}
    registry = load_registry()
    registry.append(entry)
    save_registry(registry)

    return {"dataset": dataset_key, "asset": asset, "domain": domain,
            "analysis": analysis, "merged_into": asset,
            "message": f"Added '{dataset_key}' ({len(rows)} rows) → categorized as "
                       f"{asset} ({domain}); asset health updated."}


# ------------------------- risk-exposure search -------------------------
@app.get("/api/risk-exposure")
def search_risk(
    portfolio: Optional[str] = None,
    sector: Optional[str] = None,
    region: Optional[str] = None,
    asset_class: Optional[str] = None,
    min_exposure: Optional[float] = None,
    max_var: Optional[float] = None,
    q: Optional[str] = Query(None, description="free-text match on any field"),
    sort_by: str = "exposure_usd",
    limit: int = 50,
):
    rows = load("risk_exposure")

    def keep(r):
        if portfolio and portfolio.lower() not in r["portfolio"].lower(): return False
        if sector and sector.lower() not in r["sector"].lower(): return False
        if region and region.lower() not in r["region"].lower(): return False
        if asset_class and asset_class.lower() not in r["asset_class"].lower(): return False
        if min_exposure is not None and r["exposure_usd"] < min_exposure: return False
        if max_var is not None and r["var_95"] > max_var: return False
        if q and q.lower() not in json.dumps(r).lower(): return False
        return True

    res = [r for r in rows if keep(r)]
    res.sort(key=lambda r: r.get(sort_by, 0), reverse=True)
    res = res[:limit]
    return {
        "count": len(res),
        "total_exposure_usd": round(sum(r["exposure_usd"] for r in res), 2),
        "total_var_95": round(sum(r["var_95"] for r in res), 2),
        "results": res,
    }


# ------------------------------- chat (OpenAI) -------------------------------
class ChatMsg(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    messages: list[ChatMsg]


def build_context():
    a = assets()
    lines = [f"Incident active: {a['incident_active']}",
             f"Enterprise health: {a['enterprise_health']}, SLA: {a['sla_compliance']}%, "
             f"AI readiness: {a['ai_readiness']}%, critical incidents: {a['critical_incidents']}",
             "Assets:"]
    for x in a["assets"]:
        lines.append(f"  - {x['name']} ({x['domain']}): health {x['health_score']} "
                     f"[{x['status']}], SLA {x['sla_compliance']}%")
    risk = load("risk_exposure")
    lines.append("Risk exposure rows (id|portfolio|sector|region|class|exposure_usd|var_95):")
    for r in risk[:18]:
        lines.append(f"  {r['id']}|{r['portfolio']}|{r['sector']}|{r['region']}|"
                     f"{r['asset_class']}|{r['exposure_usd']}|{r['var_95']}")
    return "\n".join(lines)


@app.post("/api/chat")
def chat(req: ChatRequest):
    key = os.getenv("OPENAI_API_KEY")
    if not key:
        raise HTTPException(500, "OPENAI_API_KEY not set in environment / .env")
    try:
        import httpx
        from openai import OpenAI
    except ImportError:
        raise HTTPException(500, "openai package not installed (pip install openai)")

    # Pass an explicit httpx.Client so we don't hit openai's internal `proxies=`
    # call path, which breaks on httpx>=0.28.
    try:
        client = OpenAI(api_key=key, http_client=httpx.Client())
    except Exception as ex:
        raise HTTPException(500, f"could not initialize OpenAI client: {ex}")

    system = (
        "You are the Data 360 assistant for Capital Group. Answer questions about the "
        "critical data assets, their health, SLA status, lineage impact, and risk exposure "
        "using ONLY the live context below. Be concise and specific. Cite asset names and "
        "numbers. If asked about risk exposure, reason over the risk rows provided.\n\n"
        f"=== LIVE DATA ===\n{build_context()}"
    )
    msgs = [{"role": "system", "content": system}] + [m.model_dump() for m in req.messages]
    try:
        resp = client.chat.completions.create(
            model=os.getenv("OPENAI_MODEL", "gpt-4o-mini"), messages=msgs, temperature=0.2, max_tokens=600,
        )
    except Exception as ex:
        raise HTTPException(502, f"OpenAI request failed: {ex}")
    return {"reply": resp.choices[0].message.content}


@app.get("/")
def root():
    return {"service": "Data 360 API", "docs": "/docs",
            "endpoints": ["/api/assets", "/api/lineage", "/api/trends",
                          "/api/risk-exposure", "/api/datasets",
                          "/api/datasets/{name}", "/api/datasets/upload",
                          "/api/incident/simulate", "/api/incident/recover", "/api/chat"]}
