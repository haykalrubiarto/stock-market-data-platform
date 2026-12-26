# Tickertown

The stock market as a 3D city: a building's height is the company's market cap, its lit windows are trading volume, and the sky follows the market's day.

**See it live: https://tickertown-c527.onrender.com** (after a quiet spell, the first visit takes about a minute to wake it up)

![The city through December 2026: sunshine, then a storm on the 15th when the market fell 2.79%, clearing again by the 24th. Then a flight to NVIDIA's building, with its price chart beside it.](docs/city.avif)

The prices are simulated: the companies are real, but none of the figures are.

Drag the slider to any trading day of the last year, or press play to watch the city grow, shrink, clear and storm.

Search for a stock or pick a building to see its price chart. Each stock has its own address, such as `/stocks/AAPL`.

Log in with a username and password to keep a watchlist, or choose "Try the demo" for your own temporary account. Passwords are hashed with Argon2, and there is no email, so a forgotten password can't be reset.

## How it works

![The browser talks over HTTPS to one Docker container on Render. In it, FastAPI serves the page and the API, and a price loader runs at every start. Both use a PostgreSQL database on Neon, which holds the prices, accounts and watchlists.](docs/how-it-works.svg)

- `frontend/`: React, TypeScript, Vite and Three.js. The page asks the API for the whole year at once, so moving through the days needs no more requests.
- `backend/`: FastAPI and PostgreSQL. It also holds the loader, which simulates a year of daily prices.
- `Dockerfile`: builds the page, then puts it in the same image as the API.

GitHub Actions checks the types and code style and runs all the tests on every push. The backend tests use a real PostgreSQL database, and a browser test visits the same image that goes live.

## Run everything in Docker

```bash
docker compose up --build
```

The page is at http://localhost:5173 and the API docs are at http://localhost:8000/docs.

The page in Docker is a copy made when the image was built, so changes to `frontend/` need another `--build`. To see edits as you make them, use the setup below.

## Work on the frontend

Run the database and API in Docker, and the Vite dev server on your own machine. You need Node 22.13 or newer.

1. If the page is already running in Docker, stop it, because both use port 5173:

   ```bash
   docker compose stop web
   ```

2. Start the API. This starts the database too:

   ```bash
   docker compose up -d --build api
   ```

3. Start the dev server:

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

Open http://localhost:5173. Saved changes appear in the browser straight away, without a rebuild.

The dev server passes `/api` requests on to http://localhost:8000. Set `API_URL` to use an API somewhere else.

## The live image

The live site is one container: the API, which also serves the built page. To build it and try it against the Compose database, on http://localhost:8080:

```bash
docker build -t tickertown .
```

```bash
docker run --rm --network stock-market-data-platform_default -p 127.0.0.1:8080:8000 -e DATABASE_URL=postgresql://tickertown:tickertown@db:5432/tickertown tickertown
```

It makes the tables and adds any missing prices each time it starts. Settings come from environment variables:

- `DATABASE_URL`: the address of the PostgreSQL database.
- `PORT`: 8000 unless set.

Session cookies need https, or `localhost` in Chrome and Firefox. `/live` answers without using the database, for a host's constant checks, and `/health` also checks the database. The image only believes visitor addresses passed on by Cloudflare and private networks, so behind other proxies, set `FORWARDED_ALLOW_IPS` to theirs.

## Checks

Frontend, from `frontend/`:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Browser, from `frontend/`, with everything running in Docker and Google Chrome installed. It visits the site like a person would: picks a building, searches, opens the demo and saves a stock.

```bash
npm run test:browser
```

It tests http://localhost:5173 unless `SITE_URL` says otherwise.

Backend, from `backend/`, with the database running and [uv](https://docs.astral.sh/uv/) installed:

```bash
uv run ruff check .
uv run mypy
uv run pytest
```

The backend tests create their own `tickertown_test` database and never touch the development data.

## Credits

The price charts use TradingView Lightweight Charts™, Copyright (c) 2025 TradingView, Inc. https://www.tradingview.com/
