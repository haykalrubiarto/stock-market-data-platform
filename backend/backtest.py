"""Were the risk estimates right? Checks them on real prices, and on simulated markets where the true risk is known.

    uv run python backtest.py

The first run downloads prices from Yahoo Finance into backend/prices/, which stays out of the repository.
"""
import json
import math
import random
from concurrent.futures import ProcessPoolExecutor
from datetime import UTC, date, datetime
from itertools import pairwise
from pathlib import Path
from urllib.request import Request, urlopen

from app.load import DRIFT, OWN_SWING, market, traits
from app.risk import WINDOW, exact, historical, weighted

STOCKS = ["AAPL", "JPM", "KO", "NFLX", "NVDA"]  # the demo's watchlist
AMOUNTS = [2000] * len(STOCKS)
START, END = date(2005, 1, 1), date(2026, 12, 24)
METHODS = {"historical": historical, "weighted": weighted}
TAILS = {"95%": 0.05, "99%": 0.01}
MARKETS = 1000
TOO_LOW = 0.8  # a deliberately wrong model: the true VaR, less 20%
GREEN = 4  # the Basel rules raise no concern at up to this many breaches of a 99% VaR in 250 days


def chance(statistic):
    """The p-value of a chi-squared statistic with one degree of freedom."""
    return math.erfc(math.sqrt(max(statistic, 0) / 2))


def likelihood(hits, days, rate):
    """Log-likelihood of this many hits."""
    return (hits * math.log(rate) if hits else 0) + ((days - hits) * math.log(1 - rate) if days > hits else 0)


def kupiec(breaches, tail):
    """Could this many breaches be luck, if the VaR were right? (Kupiec, 1995)"""
    hits, days = sum(breaches), len(breaches)
    return chance(2 * (likelihood(hits, days, hits / days) - likelihood(hits, days, tail)))


def christoffersen(breaches):
    """Could the way breaches follow each other be luck, if they were independent? (Christoffersen, 1998)"""
    pairs = list(pairwise(breaches))
    after = {was: [now for before, now in pairs if before == was] for was in (False, True)}
    hits = sum(now for _, now in pairs)
    split = sum(likelihood(sum(group), len(group), sum(group) / len(group)) for group in after.values() if group)
    return chance(2 * (split - likelihood(hits, len(pairs), hits / len(pairs))))


# ---------- real prices


def closes(symbol):
    """Closing prices by day, adjusted for splits and dividends."""
    file = Path(__file__).with_name("prices") / f"{symbol}.json"
    if not file.exists():
        begin, end = (int(datetime(d.year, d.month, d.day, 23, tzinfo=UTC).timestamp()) for d in (START, END))
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?period1={begin}&period2={end}&interval=1d"
        with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as response:
            body = response.read()
        file.parent.mkdir(exist_ok=True)
        file.write_bytes(body)
    found = json.loads(file.read_text())["chart"]["result"][0]
    prices = found["indicators"]["adjclose"][0]["adjclose"]
    return {datetime.fromtimestamp(t, UTC).date(): p for t, p in zip(found["timestamp"], prices) if p}


def real_days():
    prices = [closes(symbol) for symbol in STOCKS]
    days = sorted(set.intersection(*map(set, prices)))
    return days[1:], [
        [amount * (price[now] / price[before] - 1) for amount, price in zip(AMOUNTS, prices)]
        for before, now in pairwise(days)
    ]


def real(task):
    """Every day's loss, VaR and ES, each from the year before it."""
    method, tail = task
    _, gains = real_days()
    found = []
    for n in range(WINDOW, len(gains)):
        [risk] = METHODS[method](gains[n - WINDOW:n], [TAILS[tail]])
        found.append((-sum(gains[n]), risk.var, risk.es))
    return found


def report_real(pool):
    days = real_days()[0][WINDOW:]
    print(f"\nReal prices: {len(days)} days, {days[0]} to {days[-1]}, $2,000 each in {', '.join(STOCKS)}\n")
    print("| Method | VaR | Breaches | Expected | Kupiec p | Christoffersen p | Loss on breach days / ES | Most in a year |")
    print("|---|---|---|---|---|---|---|---|")
    tasks = [(method, tail) for tail in TAILS for method in METHODS]
    for (method, tail), found in zip(tasks, pool.map(real, tasks)):
        breaches = [loss > var for loss, var, _ in found]
        years = {}
        for day, breach in zip(days, breaches):
            years[day.year] = years.get(day.year, 0) + breach
        bad = max(years, key=lambda year: years[year])
        ratio = sum(loss for loss, var, _ in found if loss > var) / sum(es for loss, var, es in found if loss > var)
        print(f"| {method} | {tail} | {sum(breaches)} | {len(days) * TAILS[tail]:.0f} | {kupiec(breaches, TAILS[tail]):.3f} "
              f"| {christoffersen(breaches):.3f} | {ratio:.2f} | {years[bad]} ({bad}) |")


# ---------- simulated markets


def simulated(seed):
    """One year in a new market: each method's average error and its breaches of the 99% VaR."""
    rng = random.Random(f"own {seed}")
    follows = [traits(symbol)[1] for symbol in STOCKS]
    days = list(market(2 * WINDOW, f"market {seed}"))
    gains = [
        [amount * math.expm1(follow * move + rng.gauss(0, OWN_SWING)) for amount, follow in zip(AMOUNTS, follows)]
        for _, move in days
    ]
    errors = {(method, tail): 0.0 for method in METHODS for tail in TAILS}
    bias = dict(errors)
    breaches = dict.fromkeys([*METHODS, "exact", "too low"], 0)
    for n in range(WINDOW, 2 * WINDOW):
        loss = -sum(gains[n])
        found = {method: work(gains[n - WINDOW:n], TAILS.values()) for method, work in METHODS.items()}
        for at, (tail, size) in enumerate(TAILS.items()):
            truth = exact(AMOUNTS, follows, DRIFT, days[n][0], OWN_SWING, size).var
            guesses = {method: risks[at].var for method, risks in found.items()}
            for method, guess in guesses.items():
                errors[method, tail] += abs(guess / truth - 1) / WINDOW
                bias[method, tail] += (guess / truth - 1) / WINDOW
            if tail == "99%":
                for name, var in {**guesses, "exact": truth, "too low": TOO_LOW * truth}.items():
                    breaches[name] += loss > var
    return errors, bias, breaches


def report_simulated(pool):
    years = list(pool.map(simulated, range(MARKETS), chunksize=10))
    print(f"\nSimulated markets: {MARKETS} separate years of {WINDOW} days\n")
    print("| Method | VaR | Average error | Average bias |")
    print("|---|---|---|---|")
    for key in years[0][0]:
        error, bias = (sum(year[n][key] for year in years) / MARKETS for n in (0, 1))
        print(f"| {key[0]} | {key[1]} | {error:.1%} | {bias:+.1%} |")
    print("\n| 99% VaR model | Breaches a year | Years in the Basel green zone |")
    print("|---|---|---|")
    for name in years[0][2]:
        counts = [year[2][name] for year in years]
        print(f"| {name} | {sum(counts) / MARKETS:.2f} | {sum(count <= GREEN for count in counts) / MARKETS:.1%} |")


if __name__ == "__main__":
    with ProcessPoolExecutor() as pool:
        report_real(pool)
        report_simulated(pool)
