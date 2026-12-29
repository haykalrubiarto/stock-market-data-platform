from concurrent.futures import ThreadPoolExecutor

import psycopg
from conftest import LAST

from app import load


def test_the_year_is_what_the_loader_made(api):
    year = api.get("/api/year").json()
    assert year["source"] == "simulated" and year["days"][0] == "2025-12-24" and year["days"][-1] == str(LAST)
    assert year["days"] == sorted(set(year["days"])) and len(year["days"]) > 245
    caps = [stock["closes"][-1] * stock["shares"] for stock in year["stocks"]]
    assert len(caps) == 50 and caps == sorted(caps, reverse=True)
    made = {symbol: (shares, prices) for symbol, shares, prices in load.simulate(LAST)}
    for stock in year["stocks"]:
        shares, prices = made[stock["symbol"]]
        found = zip(year["days"], stock["closes"], stock["volumes"], strict=True)
        assert stock["shares"] == shares and stock["name"] == load.STOCKS[stock["symbol"]]
        assert [(str(day), close, volume) for day, close, volume in prices[-len(year["days"]):]] == list(found)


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


def test_many_visitors_at_once_all_get_an_answer(api):
    with ThreadPoolExecutor(60) as visitors:  # more than the server's 40 threads
        assert {*visitors.map(lambda _: api.get("/api/year").status_code, range(60))} == {200}
