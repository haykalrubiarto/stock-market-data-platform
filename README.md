# Stock Market Data Platform

The stock market as a 3D city: a building's height is the company's market cap, its lit windows are trading volume, and the sky follows the market's day.

- `frontend/`: React, TypeScript, Vite and Three.js
- `backend/`: FastAPI and PostgreSQL, with a year of simulated daily prices

The page still uses its own sample data. It doesn't call the API yet.

## Run everything in Docker

```bash
docker compose up --build
```

The page is at http://localhost:5173 and the API docs are at http://localhost:8000/docs.

The page in Docker is a copy made when the image was built, so changes to `frontend/` need another `--build`. To see edits as you make them, use the setup below.

## Work on the frontend

Run the database and API in Docker, and the Vite dev server on your own machine. You need Node 22.18 or newer.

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
