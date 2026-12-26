from contextlib import asynccontextmanager
from datetime import date
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query
from psycopg import Connection, OperationalError
from psycopg.rows import DictRow, dict_row
from psycopg_pool import ConnectionPool
from pydantic import BaseModel

from app.load import DATABASE_URL


def check(conn: Connection[DictRow]) -> None:
    """Runs before each use. One dead connection usually means a database restart, so replace them all at once."""
    try:
        ConnectionPool.check_connection(conn)
    except OperationalError:
        pool.check()
        raise


pool: ConnectionPool[Connection[DictRow]] = ConnectionPool(
    DATABASE_URL,
    open=False,
    timeout=3,
    # By default the pool waits longer after each failed attempt, so it can stay down long after the database is back.
    reconnect_timeout=5,
    check=check,
    kwargs={"row_factory": dict_row},
)


@asynccontextmanager
async def lifespan(_):
    with pool:
        yield


app = FastAPI(title="Tickertown API", lifespan=lifespan)


def connection():
    with pool.connection() as conn:
        yield conn


Database = Annotated[Connection[DictRow], Depends(connection)]


class Stock(BaseModel):
    symbol: str
    name: str


class Building(Stock):
    price: float
    change: float | None  # percent since the previous trading day; none on a stock's first day
    cap: float
    volume: int


class City(BaseModel):
    day: date
    source: str
    change: float | None  # the whole market's move, weighted by market cap
    stocks: list[Building]


class Price(BaseModel):
    day: date
    close: float
    volume: int


class History(Stock):
    source: str
    prices: list[Price]


@app.get("/health")
def health() -> dict[str, str]:
    """200 when the database answers, 503 when it doesn't."""
    try:
        with pool.connection() as conn:
            conn.execute("SELECT 1")
    except OperationalError:
        raise HTTPException(503, "Database unavailable.")
    return {"status": "ok"}


@app.get("/api/city")
def city(db: Database, day: date | None = None) -> City:
    """Every stock at the close of one day, largest first. A weekend or holiday gives the trading day before it."""
    # Real prices arrive a few stocks at a time, so stop at the last day that every stock has reached.
    latest = db.execute(
        """SELECT max(day) AS day FROM daily_prices
           WHERE day <= least(%s::date, (SELECT min(last) FROM (SELECT max(day) AS last FROM daily_prices GROUP BY symbol) AS ends))""",
        (day,),
    ).fetchone()
    if not latest or not latest["day"]:
        raise HTTPException(404, "No prices for that day.")
    rows = db.execute(
        """SELECT symbol, name, source, today.close AS price, volume, (today.close / before.close - 1) * 100 AS change,
                  today.close * shares AS cap, before.close * shares AS cap_before
           FROM daily_prices AS today JOIN stocks USING (symbol)
           LEFT JOIN LATERAL (
               SELECT close FROM daily_prices WHERE symbol = today.symbol AND day < today.day ORDER BY day DESC LIMIT 1
           ) AS before ON true
           WHERE day = %s AND shares IS NOT NULL ORDER BY cap DESC""",
        (latest["day"],),
    ).fetchall()
    if not rows:
        raise HTTPException(404, "No market caps for that day.")
    moved = [row for row in rows if row["cap_before"]]
    change = (sum(row["cap"] for row in moved) / sum(row["cap_before"] for row in moved) - 1) * 100 if moved else None
    return City(
        day=latest["day"], source=rows[0]["source"], change=change, stocks=[Building(**row) for row in rows]
    )


@app.get("/api/stocks")
def search(db: Database, q: Annotated[str, Query(max_length=100)] = "") -> list[Stock]:
    """Stocks whose ticker starts with, or whose name contains, the search text. Best match first."""
    rows = db.execute(
        """SELECT symbol, name FROM stocks
           WHERE starts_with(symbol, upper(%(q)s)) OR strpos(lower(name), lower(%(q)s)) > 0
           ORDER BY symbol <> upper(%(q)s), NOT starts_with(symbol, upper(%(q)s)), name""",
        {"q": q.strip()},
    ).fetchall()
    return [Stock(**row) for row in rows]


@app.get("/api/stocks/{symbol}/prices")
def prices(db: Database, symbol: str) -> History:
    """One stock's closing prices and volumes for the last year, oldest first."""
    stock = db.execute("SELECT symbol, name, source FROM stocks WHERE symbol = upper(%s)", (symbol,)).fetchone()
    if not stock:
        raise HTTPException(404, "No such stock.")
    rows = db.execute(
        """SELECT day, close, volume FROM daily_prices
           WHERE symbol = %(symbol)s
             AND day >= (SELECT max(day) FROM daily_prices WHERE symbol = %(symbol)s) - interval '1 year'
           ORDER BY day""",
        stock,
    ).fetchall()
    return History(**stock, prices=[Price(**row) for row in rows])
