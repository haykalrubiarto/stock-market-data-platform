# Tickertown

[![CI](https://github.com/haykalrubiarto/stock-market-data-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/haykalrubiarto/stock-market-data-platform/actions/workflows/ci.yml)

A market risk engine that can be marked against the truth, inside a stock market you can explore as a 3D city.

It estimates how much your own watchlist could lose in a day, as Value at Risk (VaR) and Expected Shortfall. The live market is simulated by this project, so the true risk is known and every estimate is shown next to the right answer, which real prices can't offer.

**See it live: https://tickertown-c527.onrender.com** (after a quiet spell, the first visit takes about a minute to wake it up)

![The city at sunset with the risk panel open. A table compares two VaR estimates, $263 and $239, with the true risk of $258. Below it, a chart shows a year of daily losses against them.](docs/risk.webp)

**What it found:**

- **A perfect VaR model fails the Basel backtest about one year in ten,** and a model that is 20% too low passes about one year in eight. That comes from 1,000 simulated years where the true risk is known.
- **On 21 years of real prices, reacting to volatility matters.** A loss should pass the 95% VaR about 13 times a year. With plain historical simulation that ranged from 1 to 32 times, and with volatility-weighted simulation from 8 to 18. The weighted method passed all four Kupiec and Christoffersen tests, and the plain one failed all four.

The method, the full results and their limits are in [Is the risk right?](#is-the-risk-right) below.

To try it, open the live site, choose "See what a portfolio could lose in a day", and change how much of each stock you hold.

## Is the risk right?

Say how much of each stock you hold, and the watchlist shows how much it could lose in one day: Value at Risk (the loss that should be passed on only 5% or 1% of days) and Expected Shortfall (the average loss on those days). It uses two methods. *Historical simulation* assumes tomorrow is like any day of the past year. *Weighted* resizes those days to how rough the market is now (Hull and White, 1998), measured with the RiskMetrics daily decay of 0.94. Both look back over 250 trading days.

**In simulated markets, the true risk is known.** This project wrote the market, so it can calculate the right answer and mark each estimate against it. In 1,000 simulated years of 250 days:

| 99% VaR from | Average error | Breaches a year | Years that pass the Basel test |
|---|---|---|---|
| Historical simulation | 19.5% | 3.15 | 80.5% |
| Weighted | 17.1% | 2.99 | 86.9% |
| The exact answer | 0% | 2.47 | 89.9% |
| The exact answer, less 20% | 20% | 7.67 | 12.5% |

The Basel rules raise no concern at up to four breaches in 250 days. So **a perfect model fails that test about one year in ten**, and a model that is 20% too low passes about one year in eight. The binomial formula agrees on the first: with a 1% chance of a breach each day, 89.2% of years have four or fewer. One year of breaches is too little to judge a model by.

**On real prices, only the weighted method holds up.** Over 5,279 trading days from December 2005 to December 2026, with $2,000 in each of the demo's five stocks:

| Method | VaR | Breaches | Expected | Right number? (Kupiec p) | Independent? (Christoffersen p) |
|---|---|---|---|---|---|
| Historical simulation | 95% | 304 | 264 | 0.013 | <0.001 |
| Weighted | 95% | 272 | 264 | 0.613 | 0.281 |
| Historical simulation | 99% | 76 | 53 | 0.003 | 0.029 |
| Weighted | 99% | 66 | 53 | 0.079 | 0.267 |

A p-value below 0.05 means the result is unlikely to be luck. Historical simulation fails every test: it is breached too often, and its breaches come in clusters. It adjusts so slowly that it is far too low in some years and far too high in others:

![Days in each year from 2006 to 2026 that lost more than the 95% VaR. Historical simulation swings between 1 and 32 around the right number of about 13, with peaks in 2008, 2011, 2018 and 2022. Weighted stays between 8 and 18.](docs/breaches.svg)

**The Expected Shortfall was a little low.** On the days that passed the VaR, this is how much larger the losses were than the shortfall predicted. It is a comparison, not a formal test.

| Method | 95% | 99% |
|---|---|---|
| Historical simulation | 4% | 9% |
| Weighted | 1% | 4% |

Limits: this is one portfolio of five companies that did well enough to be picked today, set back to $2,000 in each every day, with no trading costs. The real prices come from Yahoo Finance, which revises them slightly over time. The simulated market has no sudden crashes beyond its own rules, so real errors can be larger.

To run it again, install [uv](https://docs.astral.sh/uv/) and run this from `backend/`. It takes about a minute, needs no database, and redraws the chart above.

```bash
uv run python backtest.py
```

## The city

The stock market as a 3D city: a building's height is the company's market cap, its lit windows are trading volume, and the sky follows the market's day.

![The city through December 2026: sunshine, then a storm on the 15th when the market fell 2.79%, clearing again by the 24th. Then a flight to NVIDIA's building, with its price chart beside it.](docs/city.avif)

The prices are simulated: the companies are real, but none of the figures are.

Drag the slider to any trading day of the last year, or press play to watch the city grow, shrink, clear and storm.

Search for a stock or pick a building to see its price chart. Each stock has its own address, such as `/stocks/AAPL`.

Log in with a username and password to keep a watchlist, or choose "Try the demo" for your own temporary account. Passwords are hashed with Argon2, and there is no email, so a forgotten password can't be reset.

## How it works

![The browser talks over HTTPS to one Docker container on Render. In it, FastAPI serves the page and the API, and a price loader runs at every start and every six hours. Both use a PostgreSQL database on Neon, which holds the prices, accounts and watchlists.](docs/how-it-works.svg)

- `frontend/`: React, TypeScript, Vite and Three.js. The page asks the API for the whole year at once, so moving through the days, opening a chart and searching need no more requests.
- `backend/`: FastAPI and PostgreSQL. It also holds the loader, which simulates a year of daily prices.
- `backend/app/risk.py`: the VaR and Expected Shortfall calculations. `backend/backtest.py` tests them.
- `Dockerfile`: builds the page, then puts it in the same image as the API.

GitHub Actions checks the types and code style and runs all the tests on every push. The backend tests use a real PostgreSQL database, and a browser test visits the same image that goes live.

## Run everything in Docker

You need [Docker](https://docs.docker.com/get-started/get-docker/) with Compose.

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

It makes the tables and adds any missing prices each time it starts, and looks for new ones every six hours. Settings come from environment variables:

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

## License

The code is under the [MIT license](LICENSE).
