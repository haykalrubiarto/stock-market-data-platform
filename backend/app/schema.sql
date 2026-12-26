CREATE TABLE IF NOT EXISTS stocks (
    symbol text PRIMARY KEY,
    name   text NOT NULL,
    source text NOT NULL CHECK (source IN ('simulated', 'alphavantage')),
    shares bigint CHECK (shares > 0)
);

CREATE TABLE IF NOT EXISTS daily_prices (
    symbol text NOT NULL REFERENCES stocks,
    day    date NOT NULL,
    close  numeric(12, 4) NOT NULL CHECK (close > 0),
    volume bigint NOT NULL CHECK (volume >= 0),
    PRIMARY KEY (symbol, day)
);
CREATE INDEX IF NOT EXISTS daily_prices_day ON daily_prices (day);

-- Accounts arrive in stage 4.
CREATE TABLE IF NOT EXISTS users (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email         text NOT NULL,
    password_hash text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (lower(email));

-- Only a hash of each session token is kept, so a leaked table logs nobody in.
CREATE TABLE IF NOT EXISTS sessions (
    token_hash bytea PRIMARY KEY,
    user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS watchlist_items (
    user_id  bigint NOT NULL REFERENCES users ON DELETE CASCADE,
    symbol   text NOT NULL REFERENCES stocks,
    added_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, symbol)
);
