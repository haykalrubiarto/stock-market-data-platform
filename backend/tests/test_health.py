import psycopg
from fastapi.testclient import TestClient
from psycopg_pool import ConnectionPool

from app import load, main


def test_healthy_when_the_database_answers(client):
    assert client.get("/health").status_code == 200


def test_unhealthy_when_the_database_is_unreachable(monkeypatch):
    # Nothing listens on port 1, so every connection is refused, as with a stopped database.
    with ConnectionPool("postgresql://127.0.0.1:1/none", open=False, timeout=0.5) as unreachable:
        monkeypatch.setattr(main, "pool", unreachable)
        assert TestClient(main.app).get("/health").status_code == 503


def test_one_dead_connection_replaces_the_others_without_testing_each(client, monkeypatch):
    # A connection that died silently takes seconds to test, so testing several in a row outlasts the visitor.
    old = [main.pool.getconn() for _ in range(main.pool.max_size)]
    for conn in old:
        main.pool.putconn(conn)
    really_check, tested = ConnectionPool.check_connection, []

    def silent(conn):
        if conn in old:
            tested.append(conn)
            raise psycopg.OperationalError
        really_check(conn)

    monkeypatch.setattr(ConnectionPool, "check_connection", staticmethod(silent))
    assert client.get("/health").status_code == 200
    assert len(tested) == 1


def test_healthy_right_after_the_database_drops_every_connection(client):
    assert client.get("/health").status_code == 200
    with psycopg.connect(load.DATABASE_URL, autocommit=True) as conn:
        dropped = conn.execute(
            """SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity
               WHERE datname = current_database() AND pid <> pg_backend_pid()"""
        ).fetchone()
    assert dropped and dropped[0] > 0
    assert [client.get("/health").status_code for _ in range(5)] == [200] * 5
