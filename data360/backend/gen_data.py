"""Generate deterministic mock datasets for the six Tier-1 assets."""
import json, random, os
from datetime import date, timedelta

random.seed(360)
HERE = os.path.join(os.path.dirname(__file__), "data")
os.makedirs(HERE, exist_ok=True)
TODAY = date(2026, 6, 4)


def dump(name, rows):
    with open(os.path.join(HERE, name), "w") as f:
        json.dump(rows, f, indent=2)
    print(f"{name}: {len(rows)} rows")


# 1. Market Data
instruments = [
    ("AAPL", "Equity", "USD"), ("MSFT", "Equity", "USD"), ("NVDA", "Equity", "USD"),
    ("US10Y", "Fixed Income", "USD"), ("DE10Y", "Fixed Income", "EUR"),
    ("EURUSD", "FX", "USD"), ("USDJPY", "FX", "JPY"), ("BRENT", "Commodity", "USD"),
    ("GOLD", "Commodity", "USD"), ("SPX", "Index", "USD"),
]
market = []
for i, (ins, cls, ccy) in enumerate(instruments):
    market.append({
        "id": f"MKT-{1000+i}", "instrument": ins, "asset_class": cls, "currency": ccy,
        "price": round(random.uniform(20, 4500), 2), "source": random.choice(["Bloomberg", "Refinitiv", "ICE"]),
        "as_of": str(TODAY), "stale": False,
    })
dump("market_data.json", market)

# 2. Trade Data
secs = ["AAPL", "MSFT", "NVDA", "US10Y", "BRENT", "GOLD"]
trades = []
for i in range(14):
    trades.append({
        "trade_id": f"TRD-{20250+i}", "security": random.choice(secs),
        "side": random.choice(["BUY", "SELL"]), "quantity": random.randint(100, 5000),
        "price": round(random.uniform(50, 900), 2), "status": random.choice(["SETTLED", "SETTLED", "PENDING"]),
        "counterparty": random.choice(["GS", "JPM", "MS", "BarCap"]),
        "settlement_date": str(TODAY + timedelta(days=2)),
    })
dump("trade_data.json", trades)

# 3. Portfolio Holdings
portfolios = ["Global Equity", "US Core Bond", "Emerging Markets", "Balanced Growth"]
holdings = []
for p in portfolios:
    for s in random.sample(secs, 4):
        mv = round(random.uniform(1e6, 8e7), 2)
        holdings.append({
            "portfolio": p, "security": s, "quantity": random.randint(1000, 90000),
            "market_value": mv, "weight_pct": round(random.uniform(2, 22), 2), "as_of": str(TODAY),
        })
dump("portfolio_holdings.json", holdings)

# 4. Risk Exposure  (the one the search API targets)
sectors = ["Technology", "Financials", "Energy", "Healthcare", "Industrials", "Consumer"]
regions = ["North America", "Europe", "APAC", "LATAM"]
classes = ["Equity", "Fixed Income", "FX", "Commodity"]
risk = []
for i in range(18):
    exp = round(random.uniform(5e6, 1.2e8), 2)
    risk.append({
        "id": f"RSK-{500+i}", "portfolio": random.choice(portfolios),
        "asset_class": random.choice(classes), "sector": random.choice(sectors),
        "region": random.choice(regions), "exposure_usd": exp,
        "var_95": round(exp * random.uniform(0.01, 0.06), 2),
        "beta": round(random.uniform(0.4, 1.8), 2), "duration": round(random.uniform(0.5, 9.0), 2),
        "as_of": str(TODAY),
    })
dump("risk_exposure.json", risk)

# 5. Performance Returns
perf = []
for p in portfolios:
    for period in ["1D", "MTD", "QTD", "YTD"]:
        r = round(random.uniform(-3, 6), 2)
        b = round(r - random.uniform(-1.5, 1.5), 2)
        perf.append({"portfolio": p, "period": period, "return_pct": r,
                     "benchmark_pct": b, "excess_pct": round(r - b, 2), "as_of": str(TODAY)})
dump("performance_returns.json", perf)

# 6. AUM Data
aum = []
for p in portfolios + ["Firmwide"]:
    cur = round(random.uniform(2e9, 4e10), 2)
    prev = round(cur * random.uniform(0.97, 1.03), 2)
    aum.append({"entity": p, "aum_usd": cur, "prev_aum_usd": prev,
                "change_pct": round((cur - prev) / prev * 100, 2), "as_of": str(TODAY)})
dump("aum_data.json", aum)
