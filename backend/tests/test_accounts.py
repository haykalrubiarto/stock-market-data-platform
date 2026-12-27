from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from fastapi.testclient import TestClient

from app import accounts, load, main

GOOD = {"username": "Ada", "password": "correct horse"}


@pytest.fixture
def sql(api):
    """The database with its prices, and no accounts or used-up limits."""
    for limit in (main.login_tries, main.address_tries, main.signups, main.demos):
        limit.used.clear()
    with psycopg.connect(load.DATABASE_URL, autocommit=True) as conn:
        conn.execute("TRUNCATE users CASCADE")
        yield conn


@pytest.fixture
def browser(sql):
    """Makes separate visitors, each with their own cookies."""
    return lambda: TestClient(main.app, base_url="https://testserver")


@pytest.fixture
def ada(browser):
    ada = browser()
    assert ada.post("/api/signup", json=GOOD).status_code == 204
    return ada


def count(sql, table):
    return sql.execute(f"SELECT count(*) FROM {table}").fetchone()[0]


def watched(visitor):
    return [stock["symbol"] for stock in visitor.get("/api/watchlist").json()]


# ---------- accounts


def test_signing_up_logs_you_in(ada):
    assert ada.get("/api/me").json() == {"username": "Ada", "expires_at": None}


def test_only_hashes_are_stored_and_nothing_secret_is_logged(ada, sql, caplog, capfd):
    caplog.set_level("DEBUG")
    ada.post("/api/login", json=GOOD)
    token = ada.cookies["session"]
    password_hash = sql.execute("SELECT password_hash FROM users").fetchone()[0]
    assert password_hash.startswith("$argon2id$")
    stored = [bytes(row[0]) for row in sql.execute("SELECT token_hash FROM sessions")]
    assert accounts.token_hash(token) in stored and token.encode() not in stored
    logged = caplog.text + "".join(capfd.readouterr())
    assert GOOD["password"] not in logged and token not in logged


def test_the_cookie_is_protected(browser, monkeypatch):
    cookie = browser().post("/api/signup", json=GOOD).headers["set-cookie"]
    assert all(part in cookie for part in ("HttpOnly", "SameSite=lax", "Secure", "Max-Age=2592000"))
    monkeypatch.setattr(main, "SECURE_COOKIE", False)
    assert "Secure" not in browser().post("/api/login", json=GOOD).headers["set-cookie"]


@pytest.mark.parametrize("change", [
    {"password": "7 chars"}, {"username": "ab"}, {"username": "a" * 21}, {"username": "demo-1"}, {"username": "ada\n"},
])
def test_bad_sign_ups_are_refused_without_repeating_the_password(browser, sql, change):
    sent = GOOD | change
    answer = browser().post("/api/signup", json=sent)
    assert answer.status_code == 422 and sent["password"] not in answer.text
    assert count(sql, "users") == 0


def test_a_username_is_taken_in_any_case(ada, browser, sql):
    other = browser()
    answer = other.post("/api/signup", json={"username": "aDA", "password": "another password"})
    assert answer.status_code == 409 and answer.json()["detail"] == "That username is taken."
    assert other.get("/api/me").json() is None and count(sql, "users") == 1


def test_the_session_is_saved_before_the_answer_goes_out(sql):
    saved = []

    async def watching(scope, receive, send):
        async def spy(message):
            if message["type"] == "http.response.start":
                saved.append(count(sql, "sessions"))
            await send(message)
        await main.app(scope, receive, spy)

    TestClient(watching, base_url="https://testserver").post("/api/signup", json=GOOD)
    assert saved == [1]


@pytest.mark.parametrize("path", ["/api/demo", "/api/logout"])
def test_another_website_cannot_change_who_is_logged_in(ada, path):
    answer = ada.post(path, headers={"Sec-Fetch-Site": "cross-site"})
    assert answer.status_code == 403 and "set-cookie" not in answer.headers
    assert ada.get("/api/me").json()["username"] == "Ada"
    assert ada.post(path, headers={"Sec-Fetch-Site": "same-origin"}).status_code == 204


def test_unreadable_text_is_refused(ada, browser):
    assert ada.put("/api/watchlist/%00").status_code == 422
    assert ada.get("/api/stocks/%00/prices").status_code == 422
    for sent in ('{"username": "a\\u0000", "password": "wrong"}', '{"username": "Ada", "password": "\\ud800"}'):
        answer = browser().post("/api/login", content=sent, headers={"Content-Type": "application/json"})
        assert answer.status_code == 422


def test_log_in_and_out(ada, browser, sql):
    again = browser()
    assert again.post("/api/login", json=GOOD | {"username": "ADA"}).status_code == 204
    assert again.get("/api/me").json()["username"] == "Ada"

    token = again.cookies["session"]
    assert again.post("/api/logout").status_code == 204
    assert "session" not in again.cookies and again.get("/api/me").json() is None
    # A copy of the cookie is worthless too, and the other browser stays logged in.
    copy = browser()
    copy.cookies.set("session", token)
    assert copy.get("/api/watchlist").status_code == 401
    assert ada.get("/api/me").json()["username"] == "Ada"
    assert again.post("/api/logout").status_code == 204


def test_a_wrong_username_and_a_wrong_password_look_the_same(ada, browser):
    ada.post("/api/demo")
    demo = ada.get("/api/me").json()["username"]
    answers = [
        browser().post("/api/login", json={"username": name, "password": "wrong"}) for name in ("Ada", "nobody", demo)
    ]
    assert {(answer.status_code, answer.text) for answer in answers} == {
        (401, '{"detail":"Wrong username or password."}')
    }


def test_an_expired_session_is_logged_out_and_later_deleted(ada, browser, sql):
    sql.execute("UPDATE sessions SET expires_at = now() - interval '1 second'")
    assert ada.get("/api/watchlist").status_code == 401 and ada.get("/api/me").json() is None
    browser().post("/api/login", json=GOOD)
    assert count(sql, "sessions") == 1 and count(sql, "users") == 1


def test_repeated_wrong_passwords_are_stopped(ada, browser, monkeypatch):
    def log_in(**change):
        return browser().post("/api/login", json=GOOD | change)

    wrong = [log_in(password="wrong", username=name).status_code for name in ("Ada", "ada", "ADA", "aDa", "adA", "Ada")]
    assert wrong == [401] * 5 + [429]
    blocked = log_in()
    assert blocked.status_code == 429 and 0 < int(blocked.headers["retry-after"]) <= 900
    assert log_in(username="someone_else").status_code == 401

    clock = accounts.time.monotonic() + 901
    monkeypatch.setattr(accounts.time, "monotonic", lambda: clock)
    assert log_in().status_code == 204


def test_another_spelling_gets_no_extra_tries(browser):
    browser().post("/api/signup", json=GOOD | {"username": "lili"})
    # PostgreSQL lowercases the Turkish letter to a plain i, and Python doesn't.
    assert browser().post("/api/login", json=GOOD | {"username": "l\u0130li"}).status_code == 401


def test_wrong_passwords_sent_together_are_stopped_too(ada, browser):
    with ThreadPoolExecutor(12) as pool:
        codes = pool.map(
            lambda _: browser().post("/api/login", json=GOOD | {"password": "wrong"}).status_code, range(12)
        )
    assert sorted(codes) == [401] * 5 + [429] * 7


def test_guessing_across_many_usernames_is_stopped(browser):
    codes = [
        browser().post("/api/login", json={"username": f"user{n}", "password": "wrong"}).status_code for n in range(21)
    ]
    assert codes == [401] * 20 + [429]


def test_logging_in_correctly_never_uses_up_the_limit(ada, browser):
    assert {browser().post("/api/login", json=GOOD).status_code for _ in range(25)} == {204}


# ---------- watchlist


@pytest.mark.parametrize("method, path", [
    ("GET", "/api/watchlist"), ("PUT", "/api/watchlist/AAPL"), ("DELETE", "/api/watchlist/AAPL"),
])
def test_the_watchlist_needs_a_login(browser, sql, method, path):
    assert browser().request(method, path).status_code == 401
    forged = browser()
    forged.cookies.set("session", "made-up")
    assert forged.request(method, path).status_code == 401
    assert count(sql, "watchlist_items") == 0


def test_adding_twice_keeps_one_entry_and_it_survives_a_new_login(ada, browser, sql):
    assert [ada.put(f"/api/watchlist/{symbol}").status_code for symbol in ("AAPL", "aapl", "BRK.B")] == [204] * 3
    assert count(sql, "watchlist_items") == 2
    ada.post("/api/logout")
    ada.post("/api/login", json=GOOD)
    assert ada.get("/api/watchlist").json() == [
        {"symbol": "BRK.B", "name": "Berkshire Hathaway", "amount": 1000}, {"symbol": "AAPL", "name": "Apple", "amount": 1000}
    ]
    assert [ada.delete("/api/watchlist/aapl").status_code for _ in range(2)] == [204] * 2
    assert watched(ada) == ["BRK.B"]
    assert ada.put("/api/watchlist/NOPE").status_code == 404


def test_nobody_can_see_or_change_another_list(ada, browser, sql):
    ada.put("/api/watchlist/AAPL")
    ada_id = sql.execute("SELECT id FROM users").fetchone()[0]
    bob = browser()
    bob.post("/api/signup", json={"username": "bob", "password": "bobs password"})
    # Naming Ada in the address or the body changes nothing: only the session counts.
    named = {"params": {"user_id": ada_id, "user": ada_id}, "json": {"user_id": ada_id, "username": "Ada"}}
    assert bob.request("GET", "/api/watchlist", **named).json() == []
    bob.request("DELETE", "/api/watchlist/AAPL", **named)
    bob.request("PUT", "/api/watchlist/TSLA", **named)
    assert watched(ada) == ["AAPL"] and watched(bob) == ["TSLA"]


# ---------- demo


def test_demo_visitors_get_separate_lists(browser):
    one, two = browser(), browser()
    assert one.post("/api/demo").status_code == two.post("/api/demo").status_code == 204
    assert one.get("/api/me").json()["username"] != two.get("/api/me").json()["username"]
    assert watched(one) == watched(two) == sorted(main.DEMO_STOCKS)
    one.delete("/api/watchlist/AAPL")
    one.put("/api/watchlist/TSLA")
    assert "TSLA" in watched(one) and "AAPL" not in watched(one)
    assert watched(two) == sorted(main.DEMO_STOCKS)


def test_expired_demo_accounts_are_deleted_and_real_ones_stay(ada, browser, sql):
    old, new = browser(), browser()
    old.post("/api/demo")
    ada.put("/api/watchlist/IBM")
    sql.execute("UPDATE sessions SET expires_at = now() FROM users WHERE id = user_id AND username LIKE 'demo-%'")
    sql.execute("UPDATE users SET expires_at = now() WHERE username LIKE 'demo-%'")
    assert old.get("/api/watchlist").status_code == 401
    new.post("/api/demo")
    assert count(sql, "users") == 2 and count(sql, "watchlist_items") == 1 + len(main.DEMO_STOCKS)
    assert watched(ada) == ["IBM"]


def test_demo_accounts_and_sign_ups_are_limited(browser, sql):
    assert [browser().post("/api/demo").status_code for _ in range(11)] == [204] * 10 + [429]
    assert count(sql, "users") == 10
    codes = [browser().post("/api/signup", json=GOOD | {"username": f"user{n}"}).status_code for n in range(21)]
    assert codes == [204] * 20 + [429]


# ---------- databases made before there were accounts


def test_an_older_users_table_is_converted_and_keeps_its_prices(db):
    load.main()
    db.execute("""
        DROP TABLE users CASCADE;
        CREATE TABLE users (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text NOT NULL, password_hash text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX users_email ON users (lower(email))
    """)
    before = db.execute("SELECT count(*) FROM daily_prices").fetchone()
    load.main()
    load.main()
    db.execute("INSERT INTO users (username, expires_at) VALUES ('Ada', now())")
    with pytest.raises(psycopg.errors.UniqueViolation):
        db.execute("INSERT INTO users (username) VALUES ('ada')")
    assert db.execute("SELECT count(*) FROM daily_prices").fetchone() == before
