from datetime import date

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from app import load

# Tests get their own database next to the real one, rebuilt on every run.
main_url, name = load.DATABASE_URL, f"{conninfo_to_dict(load.DATABASE_URL)['dbname']}_test"
load.DATABASE_URL = make_conninfo(main_url, dbname=name)
LAST = date(2026, 12, 24)


@pytest.fixture(scope="session", autouse=True)
def database():
    with psycopg.connect(main_url, autocommit=True) as conn:
        conn.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(name)))
        conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))


@pytest.fixture
def db(monkeypatch):
    """An empty database holding the tables, with no settings from the outside."""
    monkeypatch.delenv("PRICE_SOURCE", raising=False)
    monkeypatch.delenv("ALPHA_VANTAGE_KEY", raising=False)
    monkeypatch.setattr(load.time, "sleep", lambda seconds: None)
    with psycopg.connect(load.DATABASE_URL, autocommit=True) as conn:
        conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
        yield conn


@pytest.fixture(scope="session")
def client(database):
    """The running API. Shared, because its connection pool can only be opened once."""
    from app.main import app

    # https, because the session cookie is Secure unless switched off.
    with TestClient(app, base_url="https://testserver") as running:
        yield running


@pytest.fixture(scope="module")
def api(client):
    with psycopg.connect(load.DATABASE_URL, autocommit=True) as conn:
        conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
    load.main()
    with psycopg.connect(load.DATABASE_URL) as conn:
        conn.execute("DELETE FROM daily_prices WHERE day > %s", (LAST,))
    return client
