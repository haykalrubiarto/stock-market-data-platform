# The last stage is the live site: the API, which also serves the built page.
# compose.yaml uses the "web" and "api" stages on their own for local work.

FROM node:24-slim AS web
WORKDIR /srv
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src src
COPY frontend/public public
CMD ["npm", "run", "dev", "--", "--host"]

FROM web AS site
RUN npm run build

FROM python:3.12-slim AS api
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /bin/
WORKDIR /srv
COPY backend/pyproject.toml backend/uv.lock backend/.python-version ./
RUN uv sync --locked --no-dev
COPY backend/app app
# This Python image ships uncompiled, and compiling on every start takes most of a minute on a tenth of a processor.
RUN python -m compileall -q /usr/local/lib .venv app
ENV PATH=/srv/.venv/bin:$PATH PYTHONUNBUFFERED=1
# Hand the memory of each password check straight back. Kept per thread, it passed 340 of the free plan's 512 MB.
ENV MALLOC_MMAP_THRESHOLD_=1048576
USER nobody
# One worker, because the limits on repeated tries are counted inside the process.
CMD ["sh", "-c", "python -m app.load && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]

FROM api
COPY --from=site /srv/dist site
# Requests reach Render through Cloudflare and then Render's own proxies, and each adds the address it heard from to
# X-Forwarded-For. The visitor is the last address outside these ranges. Never use "*": it believes the first address,
# which the visitor can make up. Leave out Cloudflare's IPv6 ranges: other people's Cloudflare Workers call from those.
# Cloudflare's ranges are from https://www.cloudflare.com/ips-v4
ENV FORWARDED_ALLOW_IPS=127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,\
173.245.48.0/20,103.21.244.0/22,103.22.200.0/22,103.31.4.0/22,141.101.64.0/18,108.162.192.0/18,190.93.240.0/20,\
188.114.96.0/20,197.234.240.0/22,198.41.128.0/17,162.158.0.0/15,104.16.0.0/13,104.24.0.0/14,172.64.0.0/13,131.0.72.0/22
