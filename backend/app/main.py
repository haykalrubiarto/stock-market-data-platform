import os
import secrets
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Annotated

from fastapi import Cookie, Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from psycopg import Connection, DataError, OperationalError
from psycopg.errors import ForeignKeyViolation
from psycopg.rows import DictRow, dict_row
from psycopg_pool import ConnectionPool
from pydantic import BaseModel, Field, SecretStr
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware

from app.accounts import Limit, hasher, is_password, token_hash
from app.load import DATABASE_URL, DRIFT, OWN_SWING, market, trading_days, traits
from app.risk import MIN_DAYS, WINDOW, Loss, Risk, exact, historical, weighted

# On unless switched off, so a live site can't forget it. Compose switches it off: Safari drops such cookies over http.
SECURE_COOKIE = os.environ.get("SECURE_COOKIE") != "false"


def check(conn: Connection[DictRow]) -> None:
    """Runs before each use. One dead connection usually means a database restart, so replace them all at once."""
    try:
        ConnectionPool.check_connection(conn)
    except OperationalError:
        pool.drain()
        raise


pool: ConnectionPool[Connection[DictRow]] = ConnectionPool(
    DATABASE_URL,
    open=False,
    # Neon allows about 105 connections on its smallest size, and a deploy briefly runs two copies of this.
    min_size=1,
    max_size=4,
    # Long enough for Neon to wake up, and shorter than the 10 seconds the page waits.
    timeout=8,
    # By default the pool waits longer after each failed attempt, so it can stay down long after the database is back.
    reconnect_timeout=5,
    check=check,
    # Neon closes connections when it goes to sleep. The check above notices, but one cut off without a goodbye would keep
    # it waiting for minutes, so give up on a silent connection after 3 seconds.
    kwargs={"row_factory": dict_row, "connect_timeout": 5, "tcp_user_timeout": 3000},
)


@asynccontextmanager
async def lifespan(_):
    with pool:
        yield


app = FastAPI(title="Tickertown API", lifespan=lifespan)
# Only the API's answers: Render compresses the page's files itself, and here each visitor's copy would take processor time.
app.add_middleware(GZipMiddleware, exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, "text/*"))


def connection():
    with pool.connection() as conn:
        yield conn


# "function" saves changes before the answer goes out. The default saves after, too late for the browser's next request.
# Requests beyond the pool's size wait outside the worker threads. Inside, they would hold every thread, and the requests
# that already have a connection could not finish.
Database = Annotated[
    Connection[DictRow], Depends(connection, scope="function", max_concurrency=pool.max_size)
]


@app.exception_handler(RequestValidationError)
async def invalid(_: Request, error: RequestValidationError) -> JSONResponse:
    """FastAPI's usual answer, without the copy of what was sent: that can be a password."""
    return JSONResponse({"detail": [{key: e[key] for key in ("type", "loc", "msg")} for e in error.errors()]}, 422)


@app.exception_handler(DataError)
@app.exception_handler(UnicodeEncodeError)
async def unreadable(_: Request, __: Exception) -> JSONResponse:
    """Text that can't be stored or hashed, such as a zero byte or half an emoji."""
    return JSONResponse({"detail": "That text can't be read."}, 422)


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


class StockYear(Stock):
    shares: int
    closes: list[float]
    volumes: list[int]


class Year(BaseModel):
    source: str
    days: list[date]
    stocks: list[StockYear]  # each has one close and one volume for every day


class Price(BaseModel):
    day: date
    close: float
    volume: int


class History(Stock):
    source: str
    prices: list[Price]


@app.get("/live")
async def live() -> dict[str, str]:
    """For the host's constant checks. Leaves the database alone, so that it can go to sleep."""
    return {"status": "ok"}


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


@app.get("/api/year")
def year(db: Database) -> Year:
    """The city through its last year, oldest day first. Only days that every stock has; largest stock today first."""
    rows = db.execute(
        """WITH listed AS (
               SELECT * FROM stocks WHERE shares IS NOT NULL AND symbol IN (SELECT symbol FROM daily_prices)
           ), complete AS (
               SELECT day FROM daily_prices JOIN listed USING (symbol)
               WHERE day >= (SELECT max(day) FROM daily_prices) - interval '1 year'
               GROUP BY day HAVING count(*) = (SELECT count(*) FROM listed)
           )
           SELECT symbol, name, source, shares, array_agg(day ORDER BY day) AS days,
                  array_agg(close::float8 ORDER BY day) AS closes, array_agg(volume ORDER BY day) AS volumes
           FROM daily_prices JOIN listed USING (symbol) JOIN complete USING (day)
           GROUP BY symbol, name, source, shares
           ORDER BY (array_agg(close ORDER BY day DESC))[1] * shares DESC"""
    ).fetchall()
    if not rows:
        raise HTTPException(404, "No prices yet.")
    return Year(source=rows[0]["source"], days=rows[0]["days"], stocks=[StockYear(**row) for row in rows])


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


# ---------- accounts

SESSION = timedelta(days=30)
DEMO = timedelta(days=1)
DEMO_STOCKS = ["AAPL", "NVDA", "JPM", "KO", "NFLX"]

# One person guessing one password, one address guessing across many accounts, and mass-produced accounts.
login_tries, address_tries = Limit(5, minutes=15), Limit(20, minutes=15)
signups, demos = Limit(20, minutes=60), Limit(10, minutes=60)


class Login(BaseModel):
    username: str = Field(max_length=200)
    password: SecretStr = Field(max_length=200)


class SignUp(BaseModel):
    # Demo accounts have a hyphen in their name, so they never take one that somebody wants.
    username: str = Field(pattern="^[A-Za-z0-9_]{3,20}$")
    password: SecretStr = Field(min_length=8, max_length=200)


class User(BaseModel):
    username: str
    expires_at: datetime | None  # only on a demo account


def address(request: Request) -> str:
    return request.client.host if request.client else ""


Address = Annotated[str, Depends(address)]


def same_site(sec_fetch_site: Annotated[str | None, Header()] = None) -> None:
    """For changes that need no cookie or JSON: without this, a page on another site could make them for a visitor."""
    if sec_fetch_site == "cross-site":
        raise HTTPException(403, "Do this on the site itself.")


def visitor(db: Database, session: Annotated[str | None, Cookie()] = None) -> DictRow | None:
    """The user this browser is logged in as. Nothing else in a request says who is asking."""
    if not session:
        return None
    return db.execute(
        """SELECT id, username, users.expires_at FROM sessions JOIN users ON id = user_id
           WHERE token_hash = %s AND sessions.expires_at > now()""",
        (token_hash(session),),
    ).fetchone()


Visitor = Annotated[DictRow | None, Depends(visitor)]


def user_id(visitor: Visitor) -> int:
    if not visitor:
        raise HTTPException(401, "Log in first.")
    return visitor["id"]


UserId = Annotated[int, Depends(user_id)]


def start_session(db: Connection[DictRow], response: Response, user: int, lasts: timedelta) -> None:
    # Expired rows already open nothing. Deleting them here saves having a scheduled job.
    db.execute("DELETE FROM sessions WHERE expires_at <= now()")
    db.execute("DELETE FROM users WHERE expires_at <= now()")
    token = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (%s, %s, now() + %s)",
        (token_hash(token), user, lasts),
    )
    response.set_cookie(
        "session", token, max_age=int(lasts.total_seconds()), httponly=True, samesite="lax", secure=SECURE_COOKIE
    )


@app.post("/api/signup", status_code=204)
def sign_up(db: Database, address: Address, response: Response, new: SignUp) -> None:
    """Create an account and log in to it."""
    signups.take(address)
    row = db.execute(
        "INSERT INTO users (username, password_hash) VALUES (%s, %s) ON CONFLICT DO NOTHING RETURNING id",
        (new.username, hasher.hash(new.password.get_secret_value())),
    ).fetchone()
    if not row:
        raise HTTPException(409, "That username is taken.")
    start_session(db, response, row["id"], SESSION)


@app.post("/api/login", status_code=204)
def log_in(db: Database, address: Address, response: Response, login: Login) -> None:
    # Counted and looked up in the same form: PostgreSQL's lower() reads some letters differently.
    username = login.username.lower()
    pair = (address, username)
    address_tries.take(address)
    login_tries.take(pair)
    row = db.execute("SELECT id, password_hash FROM users WHERE lower(username) = %s", (username,)).fetchone()
    # Checked even without a user: a quicker answer would give away which usernames exist.
    right = is_password(login.password.get_secret_value(), row["password_hash"] if row else None)
    if not row or not right:
        raise HTTPException(401, "Wrong username or password.")
    # Only failures count towards the limits.
    address_tries.give_back(address)
    login_tries.give_back(pair)
    start_session(db, response, row["id"], SESSION)


@app.post("/api/demo", status_code=204, dependencies=[Depends(same_site)])
def start_demo(db: Database, address: Address, response: Response) -> None:
    """Log in to a new temporary account with a few stocks on its watchlist."""
    demos.take(address)
    row = db.execute(
        "INSERT INTO users (username, expires_at) VALUES (%s, now() + %s) RETURNING id",
        (f"demo-{secrets.token_hex(6)}", DEMO),
    ).fetchone()
    assert row
    db.execute(
        "INSERT INTO watchlist_items (user_id, symbol, amount) SELECT %s, symbol, 2000 FROM stocks WHERE symbol = ANY(%s)",
        (row["id"], DEMO_STOCKS),
    )
    start_session(db, response, row["id"], DEMO)


@app.post("/api/logout", status_code=204, dependencies=[Depends(same_site)])
def log_out(db: Database, response: Response, session: Annotated[str | None, Cookie()] = None) -> None:
    if session:
        db.execute("DELETE FROM sessions WHERE token_hash = %s", (token_hash(session),))
    response.delete_cookie("session", httponly=True, samesite="lax", secure=SECURE_COOKIE)


@app.get("/api/me")
def me(visitor: Visitor) -> User | None:
    """Who is logged in, or null."""
    return User(**visitor) if visitor else None


# ---------- watchlist


class Holding(Stock):
    amount: float  # dollars


class Amount(BaseModel):
    amount: float = Field(ge=0, le=1_000_000_000, allow_inf_nan=False)


@app.get("/api/watchlist")
def watchlist(db: Database, user: UserId) -> list[Holding]:
    """The stocks on your watchlist, newest first."""
    rows = db.execute(
        """SELECT symbol, name, amount FROM watchlist_items JOIN stocks USING (symbol)
           WHERE user_id = %s ORDER BY added_at DESC, symbol""",
        (user,),
    ).fetchall()
    return [Holding(**row) for row in rows]


@app.put("/api/watchlist/{symbol}", status_code=204)
def watch(db: Database, user: UserId, symbol: str) -> None:
    """Add a stock. Adding it again changes nothing."""
    try:
        db.execute(
            "INSERT INTO watchlist_items (user_id, symbol) VALUES (%s, upper(%s)) ON CONFLICT DO NOTHING",
            (user, symbol),
        )
    except ForeignKeyViolation:
        raise HTTPException(404, "No such stock.")


@app.delete("/api/watchlist/{symbol}", status_code=204)
def unwatch(db: Database, user: UserId, symbol: str) -> None:
    db.execute("DELETE FROM watchlist_items WHERE user_id = %s AND symbol = upper(%s)", (user, symbol))


@app.patch("/api/watchlist/{symbol}", status_code=204)
def hold(db: Database, user: UserId, symbol: str, new: Amount) -> None:
    """Set how many dollars of a stock on your watchlist you hold."""
    changed = db.execute(
        "UPDATE watchlist_items SET amount = %s WHERE user_id = %s AND symbol = upper(%s)", (new.amount, user, symbol)
    )
    if not changed.rowcount:
        raise HTTPException(404, "Not on your watchlist.")


# ---------- risk

TAILS = {"95": 0.05, "99": 0.01}


class RiskDay(BaseModel):
    day: date
    loss: float | None  # what the holdings lost on the next trading day; none on the last day
    historical: dict[str, Loss]  # by confidence level
    weighted: dict[str, Risk]
    exact: dict[str, Loss] | None  # only for simulated prices


class RiskYear(BaseModel):
    symbols: list[str]  # the order of every "parts"
    days: list[RiskDay]


def turn():
    yield


# One at a time: the work can fill the whole processor for seconds, and the rest of the site has to answer meanwhile.
# Listed on the route, so that it comes before the database: those who wait hold no connection.
@app.get("/api/risk", dependencies=[Depends(turn, scope="function", max_concurrency=1)])
def risk(db: Database, user: UserId) -> RiskYear:
    """What your holdings could lose in one day, worked out after each day of the last year from the prices up to then."""
    rows = db.execute(
        """WITH held AS (
               SELECT symbol, amount, source FROM watchlist_items JOIN stocks USING (symbol)
               WHERE user_id = %s AND amount > 0 AND shares IS NOT NULL AND symbol IN (SELECT symbol FROM daily_prices)
           ), complete AS (
               SELECT day FROM daily_prices JOIN held USING (symbol)
               -- One year to show, and another for its first day to look back on.
               WHERE day >= (SELECT max(day) FROM daily_prices) - interval '2 years'
               GROUP BY day HAVING count(*) = (SELECT count(*) FROM held)
           )
           SELECT symbol, amount::float8, source, array_agg(day ORDER BY day) AS days,
                  array_agg(close::float8 ORDER BY day) AS closes
           FROM daily_prices JOIN held USING (symbol) JOIN complete USING (day)
           GROUP BY symbol, amount, source ORDER BY amount DESC, symbol""",
        (user,),
    ).fetchall()
    if not rows:
        return RiskYear(symbols=[], days=[])
    days, amounts = rows[0]["days"], [row["amount"] for row in rows]
    # Today's amounts put through each past day, one row per day.
    gains = list(zip(*(
        [row["amount"] * (after / before - 1) for before, after in zip(row["closes"], row["closes"][1:])] for row in rows
    )))
    swings = {}
    if rows[0]["source"] == "simulated":
        # The swing that was already set for the day after each day.
        dates = trading_days(days[-1])
        swings = dict(zip(dates, [swing for swing, _ in market(len(dates) + 1)][1:]))
    follows = [traits(row["symbol"])[1] for row in rows]
    result = []
    for n in range(max(MIN_DAYS, len(days) - WINDOW), len(days)):
        past = gains[max(0, n - WINDOW):n]
        swing = swings.get(days[n])
        result.append(RiskDay(
            day=days[n],
            loss=-sum(gains[n]) if n < len(gains) else None,
            historical=dict(zip(TAILS, historical(past, TAILS.values()))),
            weighted=dict(zip(TAILS, weighted(past, TAILS.values()))),
            exact=swing and {
                level: exact(amounts, follows, DRIFT, swing, OWN_SWING, tail) for level, tail in TAILS.items()
            },
        ))
    return RiskYear(symbols=[row["symbol"] for row in rows], days=result)


# ---------- the page


class Site(StaticFiles):
    """The built page. A stock's address gives the same page, which reads the address itself."""

    async def get_response(self, path, scope):
        top = path.split("/")[0]
        response = await super().get_response("index.html" if top == "stocks" else path, scope)
        # Names in assets/ change with their contents. The page itself must be fresh, or it asks for files that are gone.
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if top == "assets" else "no-cache"
        return response


# Only in the production image. During local work, Vite serves the page. Last, because it answers every other address.
SITE = Path(__file__).parents[1] / "site"
if SITE.is_dir():
    app.mount("/", Site(directory=SITE, html=True))
