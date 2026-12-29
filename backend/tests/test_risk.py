import math
import random
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Event

import pytest
from conftest import LAST
from fastapi.testclient import TestClient
from test_accounts import ada, browser, sql  # noqa: F401  the same visitors

from app import load, main, risk


def test_the_tail_is_averaged_with_part_of_a_day():
    days = [[-n] for n in range(1, 251)]
    [found] = risk.worst(days, [0.01])
    assert found.var == 248
    assert found.es == pytest.approx((250 + 249 + 248 / 2) / 2.5)


def test_parts_add_up_and_a_hedge_counts_against_the_risk():
    rng = random.Random(1)
    days = [[move, -move / 2] for move in (rng.gauss(0, 10) for _ in range(250))]
    for method in (risk.historical, risk.weighted):
        [found] = method(days, [0.05])
        assert sum(found.parts) == pytest.approx(found.es) and found.es > found.var > 0
        assert found.parts[0] > 0 > found.parts[1]


def test_too_few_days_is_an_error_and_prices_that_never_move_are_not():
    with pytest.raises(ValueError):
        risk.historical([[1.0]] * 50, [0.01])
    assert risk.weighted([[0.0]] * 100, [0.01]) == [risk.Risk(0, 0, [0])]


def test_only_the_weighted_method_reacts_to_a_storm():
    rng = random.Random(2)
    days = [[rng.gauss(0, 1)] for _ in range(240)] + [[rng.gauss(0, 4)] for _ in range(10)]
    assert risk.weighted(days, [0.05])[0].var > 1.5 * risk.historical(days, [0.05])[0].var


@pytest.mark.parametrize("amounts, follows", [([1000], [1.2]), ([5000, 2000, 500], [0.6, 1.1, 1.5])])
def test_the_exact_answer_matches_a_million_simulated_days(amounts, follows):
    rng, swing = random.Random(3), 0.012
    days = []
    # A quarter of a million draws, each used with every sign: a million days from less work.
    for _ in range(250_000):
        shock, own = rng.gauss(0, swing), [rng.gauss(0, load.OWN_SWING) for _ in amounts]
        for a in (1, -1):
            for b in (1, -1):
                days.append([sum(
                    amount * math.expm1(follow * (load.DRIFT + a * shock) + b * e)
                    for amount, follow, e in zip(amounts, follows, own)
                )])
    tails = (0.05, 0.01)
    for tail, truth in zip(tails, risk.worst(days, tails)):
        found = risk.exact(amounts, follows, load.DRIFT, swing, load.OWN_SWING, tail)
        assert found.var == pytest.approx(truth.var, rel=0.01) and found.es == pytest.approx(truth.es, rel=0.01)


# ---------- the API


def test_amounts_can_be_changed_and_only_on_your_own_watchlist(ada, browser):  # noqa: F811
    ada.put("/api/watchlist/AAPL")
    assert ada.get("/api/watchlist").json() == [{"symbol": "AAPL", "name": "Apple", "amount": 1000}]
    assert ada.patch("/api/watchlist/aapl", json={"amount": 2500.5}).status_code == 204
    ada.put("/api/watchlist/AAPL")
    assert ada.get("/api/watchlist").json()[0]["amount"] == 2500.5, "adding it again keeps the amount"
    assert ada.patch("/api/watchlist/IBM", json={"amount": 1}).status_code == 404
    for wrong in (-1, 1e10, "NaN", None):
        assert ada.patch("/api/watchlist/AAPL", json={"amount": wrong}).status_code == 422
    assert browser().patch("/api/watchlist/AAPL", json={"amount": 1}).status_code == 401
    assert browser().get("/api/risk").status_code == 401


def test_risk_scales_with_the_amount_and_skips_what_is_not_held(ada):  # noqa: F811
    assert ada.get("/api/risk").json() == {"symbols": [], "days": []}
    ada.put("/api/watchlist/AAPL")
    ada.put("/api/watchlist/IBM")
    ada.patch("/api/watchlist/IBM", json={"amount": 0})
    small = ada.get("/api/risk").json()
    assert small["symbols"] == ["AAPL"]
    ada.patch("/api/watchlist/AAPL", json={"amount": 3000})
    large = ada.get("/api/risk").json()["days"][-1]
    for method in ("historical", "weighted", "exact"):
        assert large[method]["99"]["var"] == pytest.approx(3 * small["days"][-1][method]["99"]["var"])
        assert large[method]["99"]["var"] > large[method]["95"]["var"] > 0
    assert [method for method in ("historical", "weighted", "exact") if "parts" in large[method]["99"]] == ["weighted"]


def test_risks_take_turns_and_leave_the_rest_of_the_site_free(ada, api, monkeypatch):  # noqa: F811
    ada.put("/api/watchlist/AAPL")
    running, most, started, finish = [], [], Event(), Event()

    def slow_market(count):
        running.append(count)
        most.append(len(running))
        started.set()
        finish.wait(5)
        running.pop()
        return load.market(count)

    monkeypatch.setattr(main, "market", slow_market)
    mine = {"Cookie": f"session={ada.cookies['session']}"}
    with ThreadPoolExecutor(8) as visitors:  # more than there are database connections
        risks = [visitors.submit(api.get, "/api/risk", headers=mine) for _ in range(8)]
        assert started.wait(5)
        assert api.get("/api/year").status_code == 200 and not any(risk.done() for risk in risks)
        finish.set()
    assert {risk.result().status_code for risk in risks} == {200} and most == [1] * 8


def test_a_risk_nobody_waits_for_is_not_worked_out(ada, monkeypatch):  # noqa: F811
    ada.put("/api/watchlist/AAPL")
    worked_out = []
    monkeypatch.setattr(main, "market", lambda count: worked_out.append(count) or load.market(count))

    async def hung_up(scope, receive, send):
        async def gone():
            return {"type": "http.disconnect"}
        await main.app(scope, gone, send)

    mine = {"Cookie": f"session={ada.cookies['session']}"}
    assert TestClient(hung_up, base_url="https://testserver").get("/api/risk", headers=mine).status_code == 503
    assert not worked_out
    assert ada.get("/api/risk").status_code == 200 and len(worked_out) == 1


def test_each_day_uses_only_the_past(ada, sql):  # noqa: F811
    ada.put("/api/watchlist/AAPL")
    before = ada.get("/api/risk").json()["days"]
    assert before[-1]["day"] == str(LAST) and before[-1]["loss"] is None and before[-2]["loss"] is not None
    with sql.transaction(force_rollback=False):
        sql.execute("CREATE TABLE kept AS SELECT * FROM daily_prices WHERE day > '2026-12-01'")
        sql.execute("DELETE FROM daily_prices WHERE day > '2026-12-01'")
    try:
        after = ada.get("/api/risk").json()["days"]
    finally:
        sql.execute("INSERT INTO daily_prices SELECT * FROM kept")
        sql.execute("DROP TABLE kept")
    same = {day["day"]: day for day in before}
    assert len(after) > 100
    for day in after[:-1]:
        assert day == same[day["day"]]
    assert {**after[-1], "loss": None} == {**same[after[-1]["day"]], "loss": None}


def test_the_exact_answer_uses_the_swing_set_for_the_next_day(ada):  # noqa: F811
    ada.put("/api/watchlist/AAPL")
    days = load.trading_days(LAST)
    swings = [swing for swing, _ in load.market(len(days))]
    found = {day["day"]: day for day in ada.get("/api/risk").json()["days"]}
    n = days.index(date(2026, 12, 15))
    truth = risk.exact([1000], [load.traits("AAPL")[1]], load.DRIFT, swings[n + 1], load.OWN_SWING, main.TAILS["95"])
    assert found["2026-12-15"]["exact"]["95"]["var"] == pytest.approx(truth.var)
