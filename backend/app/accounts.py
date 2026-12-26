"""Passwords, session tokens and limits on repeated tries."""
import hashlib
import math
import secrets
import threading
import time
from collections import Counter

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException

# OWASP's recommended settings. The library's own take 8 times the processor time: 4 seconds a login on the live site.
hasher = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
# Checked when the username doesn't exist, so that answer takes as long as a wrong password does.
NOBODY = hasher.hash(secrets.token_urlsafe())


def is_password(password: str, password_hash: str | None) -> bool:
    try:
        return hasher.verify(password_hash or NOBODY, password)
    except VerifyMismatchError:
        return False


def token_hash(token: str) -> bytes:
    # A token is long and random, so unlike a password it needs no slow hash.
    return hashlib.sha256(token.encode()).digest()


class Limit:
    """Allows each key a number of tries, and starts again from zero when the time is up."""

    # shortcut: counted in this process, so a restart forgets them. Count in PostgreSQL before running several processes.
    def __init__(self, tries: int, minutes: int) -> None:
        self.tries, self.seconds = tries, minutes * 60
        self.used: Counter[object] = Counter()
        self.ends = 0.0
        self.lock = threading.Lock()

    def take(self, key: object) -> None:
        """Counts before the work starts, so tries sent at the same moment can't slip past."""
        with self.lock:
            now = time.monotonic()
            if now >= self.ends:
                self.used.clear()
                self.ends = now + self.seconds
            if self.used[key] >= self.tries:
                wait = math.ceil(self.ends - now)
                raise HTTPException(
                    429, f"Too many tries. Try again in {math.ceil(wait / 60)} min.", {"Retry-After": str(wait)}
                )
            self.used[key] += 1

    def give_back(self, key: object) -> None:
        with self.lock:
            if self.used[key]:
                self.used[key] -= 1
