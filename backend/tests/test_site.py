import re
from pathlib import Path

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from psycopg_pool import ConnectionPool
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app import main

VISITOR, CLOUDFLARE, RENDER = "86.96.1.2", "104.22.100.137", "10.25.96.192"


@pytest.fixture
def site(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("the page")
    (tmp_path / "assets" / "index-abc.js").write_text("the code")
    app = FastAPI()
    app.mount("/", main.Site(directory=tmp_path, html=True))
    return TestClient(app)


@pytest.mark.parametrize("path", ["/", "/?day=2026-12-15", "/stocks/AAPL", "/stocks/BRK.B?day=2026-12-15", "/stocks/AAPL/"])
def test_every_address_of_the_page_can_be_refreshed(site, path):
    answer = site.get(path)
    assert (answer.status_code, answer.text, answer.headers["cache-control"]) == (200, "the page", "no-cache")


def test_only_files_named_after_their_contents_are_kept_by_the_browser(site):
    assert "immutable" in site.get("/assets/index-abc.js").headers["cache-control"]
    missing = site.get("/assets/index-old.js")
    assert missing.status_code == 404 and "cache-control" not in missing.headers
    assert site.get("/nothing-here").status_code == 404


def test_the_hosts_check_never_touches_the_database(monkeypatch):
    # This pool is closed, so using it at all is an error.
    monkeypatch.setattr(main, "pool", ConnectionPool("postgresql://127.0.0.1:1/none", open=False))
    assert TestClient(main.app).get("/live").status_code == 200


def test_the_api_is_compressed(api):
    assert api.get("/api/year").headers["content-encoding"] == "gzip"


@pytest.mark.parametrize("forwarded, counted_as", [
    (f"{VISITOR}, {CLOUDFLARE}, {RENDER}", VISITOR),
    (f"1.1.1.1, {VISITOR}, {CLOUDFLARE}, {RENDER}", VISITOR),  # made up by the visitor
    (f"1.1.1.1, {CLOUDFLARE}, {VISITOR}, {CLOUDFLARE}, {RENDER}", VISITOR),
    # Somebody's Cloudflare Worker: https://developers.cloudflare.com/fundamentals/reference/http-headers/
    (f"1.1.1.1, 2a06:98c0:3600::103, {CLOUDFLARE}, {RENDER}", "2a06:98c0:3600::103"),
])
def test_a_visitor_cannot_choose_the_address_they_are_counted_by(forwarded, counted_as):
    """Uses the setting from the production image, and headers as a live Render service receives them."""
    dockerfile = (Path(__file__).parents[2] / "Dockerfile").read_text().replace("\\\n", "")
    found = re.search("^ENV FORWARDED_ALLOW_IPS=(.+)$", dockerfile, re.MULTILINE)
    assert found
    app = FastAPI()

    @app.get("/")
    def address(request: Request) -> str:
        return main.address(request)

    behind = TestClient(ProxyHeadersMiddleware(app, found[1]), client=("10.0.0.1", 1))
    assert behind.get("/", headers={"X-Forwarded-For": forwarded}).json() == counted_as
