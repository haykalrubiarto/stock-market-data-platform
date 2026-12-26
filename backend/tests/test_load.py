import io
import json
from datetime import date

import pytest
from conftest import LAST

from app import load


def table(db):
    return db.execute("SELECT * FROM daily_prices ORDER BY symbol, day").fetchall()


def test_running_twice_changes_nothing(db):
    load.main()
    first = table(db)
    load.main()
    assert table(db) == first and len(first) > 50 * 250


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
