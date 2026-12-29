import io
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import pytest
from conftest import LAST

from app import load, main


def table(db):
    return db.execute("SELECT * FROM daily_prices ORDER BY symbol, day").fetchall()


def test_running_twice_changes_nothing(db):
    load.main()
    first = table(db)
    load.main()
    assert table(db) == first and len(first) > 50 * 250


def test_a_restart_only_adds_the_missing_days_and_keeps_accounts(db, monkeypatch):
    load.main()
    complete = table(db)
    db.execute("INSERT INTO users (username, password_hash) VALUES ('Ada', 'hash')")
    db.execute("INSERT INTO watchlist_items (user_id, symbol) SELECT id, 'AAPL' FROM users")
    db.execute("DELETE FROM daily_prices WHERE day > '2026-12-01'")
    db.execute("DELETE FROM daily_prices WHERE symbol = 'IBM'")
    db.execute("UPDATE daily_prices SET volume = 1 WHERE symbol = 'AAPL' AND day = '2026-12-01'")
    load.main()
    changed = [(old, new) for old, new in zip(complete, table(db), strict=True) if old != new]
    assert [new[3] for _, new in changed] == [1], "days already there are not written again"
    monkeypatch.setattr(load, "simulate", lambda last: pytest.fail("nothing is missing"))
    load.main()
    assert db.execute("SELECT username, symbol FROM users JOIN watchlist_items ON id = user_id").fetchall() == [("Ada", "AAPL")]


def test_a_removed_ticker_does_not_hold_the_others_back(db, client, monkeypatch):
    def load_without_ibm():
        with monkeypatch.context() as patch:
            patch.setattr(load, "STOCKS", {symbol: name for symbol, name in load.STOCKS.items() if symbol != "IBM"})
            load.main()

    load.main()
    main.signups.used.clear()
    client.post("/api/signup", json={"username": "Ada", "password": "correct horse"})
    for symbol in ("AAPL", "IBM"):
        client.put(f"/api/watchlist/{symbol}")
    db.execute("DELETE FROM daily_prices WHERE day > '2026-12-01'")
    load_without_ibm()
    year, risk = client.get("/api/year").json(), client.get("/api/risk").json()
    client.cookies.clear()
    latest = str(load.trading_days(date.today() - timedelta(1))[-1])
    assert len(year["stocks"]) == 49 and year["days"][-1] == latest
    assert risk["symbols"] == ["AAPL"] and risk["days"][-1]["day"] == latest

    load.main()
    load_without_ibm()
    load.main()  # put back on the same day, when no prices are missing
    assert len(client.get("/api/year").json()["stocks"]) == 50


def test_a_site_that_never_restarts_keeps_loading_after_a_failure(monkeypatch, caplog):
    class Stop:
        waits = iter([False, False, False, True])

        def wait(self, seconds):
            return next(self.waits)

    results, runs = iter([OSError("asleep"), SystemExit("wrong address"), None]), []

    def loader():
        runs.append(result := next(results))
        if result:
            raise result

    monkeypatch.setattr(load, "main", loader)
    main.keep_loading(Stop())
    assert len(runs) == 3 and caplog.text.count("could not be loaded") == 2


def test_two_copies_starting_together_both_succeed(db):
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(lambda _: load.main(), range(2)))
    assert len(table(db)) == len(load.STOCKS) * len(load.trading_days(date.today() - timedelta(1)))


@pytest.mark.parametrize("address", [
    "'postgresql://ada:SECRET@host/db'", "psql 'postgresql://ada:SECRET@host/db'", "postgresql://ada:SECRET%@host/db",
])
def test_a_mistyped_database_address_is_not_repeated(monkeypatch, address):
    monkeypatch.setattr(load, "DATABASE_URL", address)
    with pytest.raises(SystemExit) as stopped:
        load.main()
    assert "DATABASE_URL" in str(stopped.value) and "SECRET" not in str(stopped.value)


def test_a_later_run_adds_days_without_rewriting_old_ones():
    for (_, _, before), (_, _, after) in zip(load.simulate(LAST), load.simulate(date(2027, 1, 29))):
        assert after[: len(before)] == before and len(after) > len(before)


def test_markets_close_on_weekends_and_holidays():
    days = load.trading_days(date(2026, 12, 27))
    assert days[-1] == LAST and date(2026, 7, 3) not in days
    assert sum(day.year == 2026 for day in days) == 251 - 4  # 251 in the full year, 4 still to come


class AlphaVantage:
    """Stands in for the real service, with invented prices in its real format."""

    def __init__(self, limit=1000):
        self.limit, self.asked = limit, []

    def __call__(self, url, timeout):
        self.asked.append(url)
        if len(self.asked) > self.limit:
            body = {"Information": "We have detected your API key as SECRET and the limit is 25 requests per day."}
        elif "SHARES_OUTSTANDING" in url:
            body = {"data": [{"date": "2026-09-30", "shares_outstanding_basic": "1000"}]}
        elif "symbol=ANT&" in url:
            body = {"Error Message": "Invalid API call."}
        else:
            body = {"Time Series (Daily)": {
                "2026-12-25": {"4. close": "12.5000", "5. volume": "0"},
                "2026-12-24": {"4. close": "12.5000", "5. volume": "300"},
                "2026-12-23": {"4. close": "10.0000", "5. volume": "200"},
            }}
        return io.StringIO(json.dumps(body))


@pytest.fixture
def real(db, monkeypatch):
    monkeypatch.setenv("PRICE_SOURCE", "alphavantage")
    monkeypatch.setenv("ALPHA_VANTAGE_KEY", "SECRET")

    def use(service):
        monkeypatch.setattr(load, "urlopen", service)
        return service

    return use


def test_real_prices_skip_holidays_and_stay_inside_the_free_limit(db, real):
    service = real(AlphaVantage())
    load.main()
    assert len(service.asked) <= 25
    assert {day for _, day, _, _ in table(db)} == {date(2026, 12, 23), LAST}
    done = {symbol for symbol, *_ in table(db)}
    load.main()
    assert done < {symbol for symbol, *_ in table(db)}, "the next run carries on with the stocks still missing"


def test_a_refusal_keeps_what_was_loaded_and_hides_the_key(db, real, capsys):
    real(AlphaVantage(limit=5))
    load.main()
    assert len({symbol for symbol, *_ in table(db)}) == 2
    printed = capsys.readouterr().out
    assert "25 requests per day" in printed and "SECRET" not in printed


def test_simulated_and_real_prices_never_mix(db, real):
    real(AlphaVantage())
    load.main()
    with pytest.MonkeyPatch.context() as patch, pytest.raises(SystemExit, match="another source"):
        patch.setenv("PRICE_SOURCE", "simulated")
        load.main()
