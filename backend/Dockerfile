FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /bin/
WORKDIR /srv
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --locked --no-dev
COPY app app
ENV PATH=/srv/.venv/bin:$PATH PYTHONUNBUFFERED=1
USER nobody
CMD ["sh", "-c", "python -m app.load && exec uvicorn app.main:app --host 0.0.0.0"]
