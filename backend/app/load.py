"""Fill the database with daily prices. Safe to run as often as you like.

    python -m app.load                             simulated prices, no key needed
    PRICE_SOURCE=alphavantage python -m app.load   real prices, needs ALPHA_VANTAGE_KEY
"""
import json
import math
import os
import random
import sys
import time
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import psycopg
from psycopg.conninfo import conninfo_to_dict

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql://tickertown:tickertown@localhost:5432/tickertown")

# Roughly largest first: the simulation gives earlier companies a bigger starting value.
STOCKS = {
    "AAPL": "Apple", "GOOGL": "Alphabet", "MSFT": "Microsoft", "NVDA": "NVIDIA", "AMZN": "Amazon",
    "ANT": "Anthropic", "SPCX": "Space Exploration Technologies", "AVGO": "Broadcom", "META": "Meta Platforms",
    "TSLA": "Tesla", "BRK.B": "Berkshire Hathaway", "LLY": "Eli Lilly", "WMT": "Walmart", "MU": "Micron Technology",
    "V": "Visa", "JPM": "JPMorgan Chase", "AMD": "Advanced Micro Devices", "XOM": "ExxonMobil",
    "JNJ": "Johnson & Johnson", "MA": "Mastercard", "CSCO": "Cisco Systems", "ABBV": "AbbVie",
    "PLTR": "Palantir Technologies", "COST": "Costco Wholesale", "PANW": "Palo Alto Networks", "CVX": "Chevron",
    "PG": "Procter & Gamble", "KO": "Coca-Cola", "ORCL": "Oracle", "GE": "GE Aerospace", "MRK": "Merck",
    "HD": "Home Depot", "BAC": "Bank of America", "UNH": "UnitedHealth Group", "INTC": "Intel",
    "ANET": "Arista Networks", "PM": "Philip Morris International", "RTX": "RTX", "TMO": "Thermo Fisher Scientific",
    "NFLX": "Netflix", "CAT": "Caterpillar", "IBM": "IBM", "TXN": "Texas Instruments", "CRWD": "CrowdStrike",
    "MS": "Morgan Stanley", "AMGN": "Amgen", "GS": "Goldman Sachs", "WFC": "Wells Fargo", "AMAT": "Applied Materials",
    "LIN": "Linde",
}


def save(conn, symbol, shares, prices):
    conn.execute("UPDATE stocks SET shares = coalesce(%s, shares) WHERE symbol = %s", (shares, symbol))
    with conn.cursor() as cursor:
        cursor.executemany(
            """INSERT INTO daily_prices (symbol, day, close, volume) VALUES (%s, %s, %s, %s)
               ON CONFLICT (symbol, day) DO UPDATE SET close = excluded.close, volume = excluded.volume""",
            [(symbol, *price) for price in prices],
        )


# ---------- simulated prices

FIRST_DAY = date(2025, 12, 1)
# shortcut: New York Stock Exchange holidays through 2028, add more before 2029.
HOLIDAYS = {date.fromisoformat(day) for day in """
    2025-12-25
    2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25
    2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24
    2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25
""".split()}


def trading_days(last):
    days = (FIRST_DAY + timedelta(n) for n in range((last - FIRST_DAY).days + 1))
    return [day for day in days if day.weekday() < 5 and day not in HOLIDAYS]


DRIFT = 0.0006  # the market's average daily move
OWN_SWING = 0.011  # how far a stock moves by itself on a typical day


def market(count, seed="market"):
    """Yield (swing, move) for each day: how far the market was likely to move, and how far it did."""
    rng, swing = random.Random(seed), 0.008
    for _ in range(count):
        move = rng.gauss(DRIFT, swing)
        yield swing, move
        # Big days follow big days, as in real markets.
        swing = 0.0012 + 0.7 * swing + 0.2 * abs(move)


def traits(symbol):
    """A stock's starting price, how strongly it follows the market, its turnover, and the dice for its days."""
    rng = random.Random(symbol)
    return rng.uniform(40, 600), rng.uniform(0.5, 1.6), rng.uniform(0.002, 0.012), rng


def simulate(last):
    """Yield (symbol, shares, prices). Fixed seeds: a later run gives the same days again, and then the new ones."""
    days = trading_days(last)
    moves = [move for _, move in market(len(days))]
    for rank, symbol in enumerate(STOCKS):
        price, follows, turnover, rng = traits(symbol)
        shares = round(5.2e12 / (1 + 0.42 * rank) / price)
        prices = []
        for day, move in zip(days, moves):
            change = follows * move + rng.gauss(0, OWN_SWING)
            price *= math.exp(change)
            traded = shares * turnover * math.exp(rng.gauss(0, 0.25)) * (1 + 15 * abs(change))
            prices.append((day, round(price, 2), round(traded)))
        yield symbol, shares, prices


def load_simulated(conn, last=None):
    """Add the days that are missing. Every start of the live site runs this, so with nothing to add it stops at once."""
    last = last or date.today() - timedelta(1)
    newest = dict(conn.execute(
        "SELECT symbol, max(day) FROM daily_prices JOIN stocks USING (symbol) WHERE shares IS NOT NULL GROUP BY symbol"
    ).fetchall())
    due = trading_days(last)[-1]
    if all(newest.get(symbol, date.min) >= due for symbol in STOCKS):
        return
    for symbol, shares, prices in simulate(last):
        save(conn, symbol, shares, [price for price in prices if price[0] > newest.get(symbol, date.min)])


# ---------- Alpha Vantage

DAILY_REQUESTS = 25


class Refused(Exception):
    """Alpha Vantage will not answer this key again for now."""


def fetch(function, symbol, key):
    query = urlencode({"function": function, "symbol": symbol.replace(".", "-"), "apikey": key})
    with urlopen(f"https://www.alphavantage.co/query?{query}", timeout=30) as response:
        body = json.load(response)
    # Limits and errors arrive as a normal 200 answer, and the text can repeat the key.
    if refusal := body.get("Information") or body.get("Note"):
        raise Refused(refusal.replace(key, "[your key]"))
    return body


def load_alphavantage(conn, key):
    """Refresh the most out-of-date stocks until the free daily limit is used up."""
    stale = conn.execute(
        """SELECT symbol, shares FROM stocks LEFT JOIN daily_prices USING (symbol)
           WHERE symbol = ANY(%s) GROUP BY symbol ORDER BY max(day) NULLS FIRST, symbol""",
        (list(STOCKS),),
    ).fetchall()
    left = DAILY_REQUESTS
    for symbol, shares in stale:
        # shortcut: the share count is fetched once and the prices are not adjusted for splits, so a split looks like a
        # crash. Handle both before showing real prices to anyone.
        needed = 1 if shares else 2
        if needed > left:
            break
        left -= needed
        try:
            # The free plan returns the latest 100 days.
            days = fetch("TIME_SERIES_DAILY", symbol, key).get("Time Series (Daily)")
            time.sleep(1)
            if not shares:
                counts = fetch("SHARES_OUTSTANDING", symbol, key).get("data")
                shares = int(counts[0]["shares_outstanding_basic"]) if counts else None
                time.sleep(1)
        except Refused as refusal:
            print(f"Stopped at {symbol}: {refusal}")
            break
        if not days:
            print(f"{symbol}: no prices available")
            continue
        # Market holidays come back as a copy of the day before with zero volume.
        save(conn, symbol, shares, [
            (day, row["4. close"], int(row["5. volume"])) for day, row in days.items() if int(row["5. volume"])
        ])
        conn.commit()
        print(f"{symbol}: up to {max(days)}")


def main():
    source = os.environ.get("PRICE_SOURCE", "simulated")
    key = os.environ.get("ALPHA_VANTAGE_KEY")
    if source not in ("simulated", "alphavantage"):
        sys.exit("PRICE_SOURCE must be simulated or alphavantage.")
    if source == "alphavantage" and not key:
        sys.exit("Set ALPHA_VANTAGE_KEY to load real prices.")
    try:
        conninfo_to_dict(DATABASE_URL)
    except psycopg.ProgrammingError:
        # The error itself can repeat the password.
        sys.exit("DATABASE_URL is not a valid address. It must start with postgresql:// and have no quotes around it.")
    with psycopg.connect(DATABASE_URL) as conn:
        # During a deploy two copies can start together, so they take turns. Each commit ends a turn.
        take_turn = "SELECT pg_advisory_xact_lock(1)"
        conn.execute(take_turn)
        conn.execute(Path(__file__).with_name("schema.sql").read_text())
        if conn.execute("SELECT 1 FROM stocks WHERE source <> %s LIMIT 1", (source,)).fetchone():
            sys.exit(f"This database holds prices from another source. Use an empty one for {source}.")
        with conn.cursor() as cursor:
            cursor.executemany(
                """INSERT INTO stocks (symbol, name, source) VALUES (%s, %s, %s)
                   ON CONFLICT (symbol) DO UPDATE SET name = excluded.name""",
                [(symbol, name, source) for symbol, name in STOCKS.items()],
            )
        # A ticker taken off the list gets no new prices. Without a share count, the city and the risk stop waiting for it.
        conn.execute("UPDATE stocks SET shares = NULL WHERE symbol <> ALL(%s)", (list(STOCKS),))
        conn.commit()
        conn.execute(take_turn)
        if source == "simulated":
            load_simulated(conn)
        else:
            load_alphavantage(conn, key)


if __name__ == "__main__":
    main()
