from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from conftest import LAST

from app import load


def symbols_of(stocks):
    return [stock["symbol"] for stock in stocks]


def symbols(response):
    return symbols_of(response.json())


def test_the_city_opens_on_the_latest_day(api):
    city = api.get("/api/city").json()
    caps = [stock["cap"] for stock in city["stocks"]]
    assert city["day"] == str(LAST) and city["source"] == "simulated"
    assert len(caps) == 50 and caps == sorted(caps, reverse=True)


def test_changes_match_the_price_history(api):
    city = api.get("/api/city").json()
    apple = next(stock for stock in city["stocks"] if stock["symbol"] == "AAPL")
    before, last = api.get("/api/stocks/AAPL/prices").json()["prices"][-2:]
    assert apple["price"] == last["close"] and apple["volume"] == last["volume"]
    assert apple["change"] == pytest.approx((last["close"] / before["close"] - 1) * 100)
    was = sum(stock["cap"] / (1 + stock["change"] / 100) for stock in city["stocks"])
    assert city["change"] == pytest.approx((sum(stock["cap"] for stock in city["stocks"]) / was - 1) * 100)


@pytest.mark.parametrize("asked, given", [
    ("2026-07-04", "2026-07-02"),  # a Saturday, after a Friday holiday
    ("2026-01-23", "2026-01-23"),
    ("2030-01-01", str(LAST)),
])
def test_days_without_trading_give_the_day_before(api, asked, given):
    assert api.get("/api/city", params={"day": asked}).json()["day"] == given


def test_the_year_matches_the_city_on_every_day(api):
    year = api.get("/api/year").json()
    assert year["source"] == "simulated" and year["days"][0] == "2025-12-24" and year["days"][-1] == str(LAST)
    assert year["days"] == sorted(set(year["days"])) and len(year["days"]) > 245
    for at in (0, 100, -1):
        city = {stock["symbol"]: stock for stock in api.get("/api/city", params={"day": year["days"][at]}).json()["stocks"]}
        assert len(city) == len(year["stocks"]) == 50
        for stock in year["stocks"]:
            there = city[stock["symbol"]]
            assert (stock["closes"][at], stock["volumes"][at]) == (there["price"], there["volume"])
            assert stock["closes"][at] * stock["shares"] == pytest.approx(there["cap"])
    assert symbols_of(year["stocks"]) == symbols_of(api.get("/api/city").json()["stocks"])


def test_the_year_is_sent_compressed(api):
    small = api.get("/api/year", headers={"Accept-Encoding": "gzip"})
    plain = api.get("/api/year", headers={"Accept-Encoding": "identity"})
    assert small.headers["content-encoding"] == "gzip" and "content-encoding" not in plain.headers
    assert int(small.headers["content-length"]) < int(plain.headers["content-length"]) * 0.6
    assert small.json() == plain.json()


def test_the_year_skips_days_that_a_stock_is_missing(api):
    with psycopg.connect(load.DATABASE_URL, autocommit=True) as conn:
        gone = conn.execute("DELETE FROM daily_prices WHERE symbol = 'IBM' AND day = '2026-06-10' RETURNING *").fetchone()
        try:
            year = api.get("/api/year").json()
            assert "2026-06-10" not in year["days"] and "2026-06-11" in year["days"]
            assert {len(stock["closes"]) for stock in year["stocks"]} == {len(year["days"])}
        finally:
            conn.execute("INSERT INTO daily_prices VALUES (%s, %s, %s, %s)", gone)


def test_the_year_leaves_out_stocks_without_a_share_count(api):
    with psycopg.connect(load.DATABASE_URL, autocommit=True) as conn:
        shares = conn.execute("SELECT shares FROM stocks WHERE symbol = 'IBM'").fetchone()
        try:
            conn.execute("UPDATE stocks SET shares = NULL WHERE symbol = 'IBM'")
            year = api.get("/api/year").json()
            assert len(year["stocks"]) == 49 and len(year["days"]) > 245
            conn.execute("BEGIN; CREATE TABLE aside AS TABLE daily_prices; TRUNCATE daily_prices; COMMIT")
            assert api.get("/api/year").status_code == 404
            conn.execute("INSERT INTO daily_prices TABLE aside; DROP TABLE aside")
        finally:
            conn.execute("UPDATE stocks SET shares = %s WHERE symbol = 'IBM'", shares)


def test_the_first_day_has_no_change(api):
    city = api.get("/api/city", params={"day": "2025-12-01"}).json()
    assert city["change"] is None and city["stocks"][0]["change"] is None


def test_the_city_waits_until_every_stock_has_the_day(api):
    with psycopg.connect(load.DATABASE_URL, autocommit=True) as conn:
        gone = conn.execute("DELETE FROM daily_prices WHERE symbol = 'IBM' AND day = %s RETURNING *", (LAST,)).fetchone()
        try:
            assert api.get("/api/city").json()["day"] == "2026-12-23"
        finally:
            conn.execute("INSERT INTO daily_prices VALUES (%s, %s, %s, %s)", gone)


def test_many_visitors_at_once_all_get_an_answer(api):
    with ThreadPoolExecutor(60) as visitors:  # more than the server's 40 threads
        assert {*visitors.map(lambda _: api.get("/api/city").status_code, range(60))} == {200}


def test_bad_days_are_refused(api):
    assert api.get("/api/city", params={"day": "2020-01-01"}).status_code == 404
    assert api.get("/api/city", params={"day": "yesterday"}).status_code == 422


def test_search(api):
    assert symbols(api.get("/api/stocks", params={"q": "v"}))[0] == "V"
    assert symbols(api.get("/api/stocks", params={"q": " apple "})) == ["AAPL"]
    assert symbols(api.get("/api/stocks", params={"q": "brk."})) == ["BRK.B"]
    assert symbols(api.get("/api/stocks", params={"q": "%"})) == []
    assert len(symbols(api.get("/api/stocks"))) == 50


def test_a_year_of_prices(api):
    history = api.get("/api/stocks/brk.b/prices").json()
    days = [price["day"] for price in history["prices"]]
    assert history["name"] == "Berkshire Hathaway" and len(days) > 245
    assert days == sorted(set(days)) and days[0] == "2025-12-24" and days[-1] == str(LAST)
    assert api.get("/api/stocks/NOPE/prices").status_code == 404
