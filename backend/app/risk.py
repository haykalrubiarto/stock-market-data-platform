"""How much a set of holdings could lose in one day.

Value at Risk (VaR) at 95% is the loss that should be passed on only 5% of days.
Expected Shortfall (ES) at 95% is the average loss on those 5% of days.

Two methods estimate them from past prices. For simulated prices, the exact answer is known too, so the estimates can be
marked against it.
"""
import math
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from statistics import NormalDist

WINDOW = 250  # past days that an estimate looks at, about one year
MIN_DAYS = 100  # with fewer, the worst 1% is less than one day
DECAY = 0.94  # RiskMetrics' daily figure: how much of yesterday's variance carries over to today


@dataclass
class Loss:
    var: float
    es: float


@dataclass
class Risk(Loss):
    parts: list[float]  # what each holding adds to the ES; negative when it softens the worst days


def worst(days: Sequence[Sequence[float]], tails: Collection[float], sizes: Sequence[float] | None = None) -> list[Risk]:
    """The risk at each tail when these days are equally likely to come next. A day lists the gain on each holding.

    Sizes make each day that many times as large. The site has little processor time, so the days are ranked once for all
    tails, and only the few worst are split by holding.
    """
    sizes = sizes or [1] * len(days)
    totals = [sum(day) * size for day, size in zip(days, sizes)]
    ranked = sorted(range(len(days)), key=totals.__getitem__)
    found = []
    for tail in tails:
        length = round(len(days) * tail, 9)
        if length < 1:
            raise ValueError("Too few days for a tail this small.")
        # The tail rarely ends on a whole day: 1% of 250 days is the worst two and half of the third.
        share = [min(1, length - n) / length for n in range(math.ceil(length))]
        parts = [-sum(part * sizes[n] * days[n][i] for part, n in zip(share, ranked)) for i in range(len(days[0]))]
        found.append(Risk(var=-totals[ranked[len(share) - 1]], es=sum(parts), parts=parts))
    return found


def historical(days: Sequence[Sequence[float]], tails: Collection[float]) -> list[Risk]:
    """Assumes that tomorrow is like any day of the past year."""
    return worst(days[-WINDOW:], tails)


def weighted(days: Sequence[Sequence[float]], tails: Collection[float]) -> list[Risk]:
    """Filtered historical simulation (Hull and White, 1998): past days, resized to how rough the market is now."""
    days = days[-WINDOW:]
    totals = [sum(day) for day in days]
    variance = sum(total**2 for total in totals) / len(totals)
    expected = []
    for total in totals:
        expected.append(math.sqrt(variance))
        variance = DECAY * variance + (1 - DECAY) * total**2
    if not all(expected):
        return worst(days, tails)  # nothing has moved, so there is nothing to resize
    now = math.sqrt(variance)
    return worst(days, tails, [now / then for then in expected])


def exact(amounts: Sequence[float], follows: Sequence[float], drift: float, swing: float, own: float, tail: float) -> Loss:
    """The true risk in the simulated market, where a stock's log return is follows * N(drift, swing) + N(0, own).

    Treats the holdings together as lognormal, which is exact for one stock and very close for several.
    """
    total = sum(amounts)
    if not total:
        return Loss(0, 0)
    beta = sum(amount * follow for amount, follow in zip(amounts, follows)) / total
    mean = beta * drift
    variance = (beta * swing) ** 2 + own**2 * sum((amount / total) ** 2 for amount in amounts)
    sd = math.sqrt(variance)
    z = NormalDist().inv_cdf(tail)
    es = total * (1 - math.exp(mean + variance / 2) * NormalDist().cdf(z - sd) / tail)
    return Loss(var=total * (1 - math.exp(mean + z * sd)), es=es)
