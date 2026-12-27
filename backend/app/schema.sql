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

CREATE TABLE IF NOT EXISTS users (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username      text NOT NULL,
    password_hash text, -- none on a demo account, so nobody can log in to one
    created_at    timestamptz NOT NULL DEFAULT now(),
    expires_at    timestamptz -- only on a demo account
);
-- Databases made before there were accounts have an email here instead of a username.
DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'users'::regclass AND attname = 'email') THEN
        ALTER TABLE users RENAME COLUMN email TO username;
        ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
        ALTER TABLE users ADD COLUMN expires_at timestamptz;
        ALTER INDEX users_email RENAME TO users_username;
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users (lower(username));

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
-- Dollars held, for working out the risk. Watchlists made before this get the same starting amount as new stocks.
ALTER TABLE watchlist_items ADD COLUMN IF NOT EXISTS amount numeric(12, 2) NOT NULL DEFAULT 1000
    CHECK (amount BETWEEN 0 AND 1000000000);
