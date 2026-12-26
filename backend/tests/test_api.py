import psycopg
import pytest
from conftest import LAST

from app import load


@pytest.fixture(scope="module")
def api(client):
    with psycopg.connect(load.DATABASE_URL, autocommit=True) as conn:
        conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
    load.main()
    with psycopg.connect(load.DATABASE_URL) as conn:
        conn.execute("DELETE FROM daily_prices WHERE day > %s", (LAST,))
    return client


def symbols(response):
    return [stock["symbol"] for stock in response.json()]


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


def test_the_page_can_show_a_storm(api):
    """frontend/src/api.ts asks for this day by name. The sky is a full storm from -2.5%."""
    city = api.get("/api/city", params={"day": "2026-12-15"}).json()
    assert city["day"] == "2026-12-15" and city["change"] < -2.5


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
