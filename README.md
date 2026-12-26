# Stock Market Data Platform

The stock market as a 3D city: a building's height is the company's market cap, its lit windows are trading volume, and the sky follows the market's day.

- `frontend/`: React, TypeScript, Vite and Three.js
- `backend/`: FastAPI and PostgreSQL, with a year of simulated daily prices

The city, prices and weather all come from the API. The prices are simulated: the companies are real, but none of the figures are.

Drag the slider to any trading day of the last year, or press play to watch the city grow, shrink, clear and storm.

Search for a stock or pick a building to see its price chart. Each stock has its own address, such as `/stocks/AAPL`.

Log in with a username and password to keep a watchlist, or choose "Try the demo" for your own temporary account. Passwords are hashed with Argon2, and there is no email, so a forgotten password can't be reset.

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

## Checks

Frontend, from `frontend/`:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Backend, from `backend/`, with the database running and [uv](https://docs.astral.sh/uv/) installed:

```bash
uv run ruff check .
uv run mypy
uv run pytest
```

The backend tests create their own `tickertown_test` database and never touch the development data.

## Credits

The price charts use TradingView Lightweight Charts™, Copyright (c) 2025 TradingView, Inc. https://www.tradingview.com/
