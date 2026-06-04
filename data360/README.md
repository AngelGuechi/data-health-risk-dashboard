# Data 360 — Single Pane of Glass (Capital Group MVP)

Monitor critical data assets: health scores, SLA compliance, business lineage,
incident root-cause + downstream impact, trends, AI readiness, and a data
assistant chatbot (OpenAI) grounded on the live data.

## Stack
- **Backend:** FastAPI + mock JSON datasets, risk-exposure search API, OpenAI `/chat`
- **Frontend:** React (Vite) + Recharts + Tailwind (CDN)

## Run

### 1. Backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env        # add your OPENAI_API_KEY
python gen_data.py          # (datasets already included; regenerates if needed)
uvicorn main:app --reload --port 8000
```
API docs at http://localhost:8000/docs

### 2. Frontend
```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173
```
Point at a non-default API with `VITE_API_URL=http://host:8000 npm run dev`.

## Key endpoints
| Method | Path | Purpose |
|---|---|---|
| GET  | `/api/assets` | health scores, SLA, AI readiness, KPIs |
| GET  | `/api/lineage` | lineage edges + impacted flags |
| GET  | `/api/trends` | 14-pt health/SLA/incident series |
| GET  | `/api/risk-exposure` | **search** (portfolio, sector, region, asset_class, min_exposure, max_var, q, sort_by) |
| GET  | `/api/datasets` | list all datasets (built-in + uploaded) with analysis |
| GET  | `/api/datasets/{name}` | raw rows + agent analysis for any dataset |
| POST | `/api/datasets/upload` | **upload** a JSON/CSV file; agent categorizes + scores + merges it into asset health |
| POST | `/api/incident/simulate` / `/recover` | toggle the Market Data failure |
| POST | `/api/chat` | OpenAI assistant grounded on live data |

### Risk-exposure search examples
```
/api/risk-exposure?sector=Technology
/api/risk-exposure?portfolio=Global%20Equity&min_exposure=50000000&sort_by=var_95
/api/risk-exposure?region=APAC&asset_class=Equity
```

## Adding a dataset

Click **Add Dataset** in the dashboard header (or `POST /api/datasets/upload`) and pick a
`.json` or `.csv` file. A rule-based agent **categorizes** the file into the closest of the
six assets (by matching column names + values to keyword signatures) and **scores** its
health on four metrics, which are then blended into that asset's health:

- **Quality** = cell completeness (×0.6) + per-column type consistency (×0.4)
- **Freshness** = newest date found in the data vs. today (~3 pts lost per day of age)
- **Availability** = share of rows with a populated identifier (`id`/`key`/`code`/`symbol`/`ticker`)
- **Reliability** = uniqueness of that identifier (duplicates lower it)

Uploads are persisted to `data/upload_<name>.json` and tracked in `data/_uploads.json`
(survive restarts). Click any asset row to open a drawer showing the stored rows and the
agent's analysis. The `+N` badge on an asset shows how many uploaded datasets back it.

### Generating test datasets (LLM prompt)

Paste this into any LLM to produce upload-ready synthetic data aligned to what the
analyzer/categorizer actually inspect. Fill in the bracketed request at the bottom.

```text
You are generating synthetic test datasets for the "Data 360" data-monitoring app.
The app ingests an uploaded .json or .csv file, then a rule-based agent (a) categorizes
it into one of six existing assets and (b) scores its health on four metrics. Your output
must be designed so categorization and scoring behave predictably.

OUTPUT FORMAT
- Return a JSON array of flat objects (all rows share the same keys), OR an equivalent CSV
  with a header row.
- Generate 30-60 rows unless told otherwise.
- Use realistic values; no comments or prose around the JSON.

CATEGORIZATION (pick ONE target asset and use its column names)
The agent matches column names (weighted x2) and sampled values (x1) against these keyword
signatures. To force a category, include its keywords as column names:
- Risk Exposure       (Risk):         var, exposure, risk, stress, drawdown, volatility
- Trade Data          (Transactions): trade, order, fill, buy, sell, settlement, counterparty
- Portfolio Holdings  (Positions):    holding, position, weight, portfolio, allocation, shares
- Performance Returns (Performance):  return, performance, benchmark, alpha, attribution, yield
- AUM Data            (Reporting):    aum, assets_under, nav, fund_size, report
- Market Data         (Reference):    price, instrument, ticker, quote, currency, market, as_of

HEALTH SCORING (four metrics, 0-100) - build the data so it scores how I ask:
- Quality     = cell completeness (non-null/non-empty) x0.6 + per-column type consistency x0.4.
                To lower it: leave some cells null/empty, or mix types in a column.
- Freshness   = based on the newest date in any field vs today; loses ~3 pts per day of age.
                To keep it high: include a recent ISO date column (e.g. as_of, 2026-06-04).
- Availability= share of rows with a populated identifier column (name matches id/key/code/
                symbol/ticker). Always include one (e.g. id, trade_id).
- Reliability = uniqueness of that identifier (duplicates lower it). Unique IDs = high.

REFERENCE SCHEMAS (match these to look authentic)
- Risk Exposure:       id (RSK-###), portfolio, asset_class, sector, region, exposure_usd (float),
                       var_95 (float), beta (float), duration (float), as_of (YYYY-MM-DD)
- Trade Data:          trade_id (TRD-#####), security, side (BUY/SELL), quantity (int),
                       price (float), status (SETTLED/PENDING/FAILED), counterparty,
                       settlement_date (YYYY-MM-DD)
- Market Data:         id (MKT-####), instrument, asset_class, currency, price (float), source,
                       as_of (YYYY-MM-DD), stale (bool)
- Portfolio Holdings:  id, portfolio, security, shares, weight, allocation, as_of
- Performance Returns: id, portfolio, benchmark, return_pct, alpha, yield_pct, as_of
- AUM Data:            id, fund, aum_usd, nav, fund_size, report_date

MY REQUEST
Generate a dataset for the [ASSET NAME] asset, format [JSON|CSV], [N] rows, with a target
health profile of [e.g. high quality & fresh / degraded: ~15% missing cells, dates ~10 days
old, a few duplicate IDs].
```

Examples to fill the last line:
- `Risk Exposure` asset, `JSON`, `40` rows, high quality and fresh (today's date, unique IDs, no missing cells).
- `Trade Data` asset, `CSV`, `50` rows, degraded: ~20% of `counterparty` cells empty, `settlement_date` ~12 days old, and 5 duplicate `trade_id`s.

## Demo flow
1. Open dashboard — six assets healthy.
2. Ask the assistant "Which assets are unhealthy?" / "What's our largest risk exposure?"
3. Trigger Market Data Failure → health drops, SLA breaches, lineage lights up, impact panel + AI readiness fall.
4. Ask the assistant about the incident — answers reflect the new state.
5. Run Recovery → back to green.

## Datasets (backend/data/)
market_data · trade_data · portfolio_holdings · risk_exposure · performance_returns · aum_data

> Note: `data360_mvp.jsx` (Claude artifact) is the same dashboard with data embedded
> and the chatbot wired to the in-Claude model, so it runs live with no backend/key.
