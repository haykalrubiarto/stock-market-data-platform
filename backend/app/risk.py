"""How much a set of holdings could lose in one day.

Value at Risk (VaR) at 95% is the loss that should be passed on only 5% of days.
Expected Shortfall (ES) at 95% is the average loss on those 5% of days.

Two methods estimate them from past prices. For simulated prices, the exact answer is known too, so the estimates can be
marked against it.
"""
import math
from collections.abc import Sequence
from dataclasses import dataclass
from statistics import NormalDist

WINDOW = 250  # past days that an estimate looks at, about one year
MIN_DAYS = 100  # with fewer, the worst 1% is less than one day
DECAY = 0.94  # RiskMetrics' daily figure: how much of yesterday's variance carries over to today


@dataclass
class Risk:
    var: float
    es: float
    parts: list[float]  # what each holding adds to the ES; negative when it softens the worst days


def worst(days: Sequence[Sequence[float]], tail: float) -> Risk:
    """Risk when each of these days is equally likely to come next. A day lists the gain on each holding."""
    ranked = sorted(days, key=sum)
    size = round(len(ranked) * tail, 9)
    if size < 1:
        raise ValueError("Too few days for a tail this small.")
    # The tail rarely ends on a whole day: 1% of 250 days is the worst two and half of the third.
    share = [min(1, size - n) / size for n in range(math.ceil(size))]
    parts = [-sum(part * day[i] for part, day in zip(share, ranked)) for i in range(len(ranked[0]))]
    return Risk(var=-sum(ranked[len(share) - 1]), es=sum(parts), parts=parts)


def historical(days: Sequence[Sequence[float]], tail: float) -> Risk:
    """Assumes that tomorrow is like any day of the past year."""
    return worst(days[-WINDOW:], tail)


def weighted(days: Sequence[Sequence[float]], tail: float) -> Risk:
    """Filtered historical simulation (Hull and White, 1998): past days, resized to how rough the market is now."""
    days = days[-WINDOW:]
    totals = [sum(day) for day in days]
    variance = sum(total**2 for total in totals) / len(totals)
    expected = []
    for total in totals:
        expected.append(math.sqrt(variance))
        variance = DECAY * variance + (1 - DECAY) * total**2
    if not all(expected):
        return worst(days, tail)  # nothing has moved, so there is nothing to resize
    now = math.sqrt(variance)
    return worst([[gain * now / then for gain in day] for day, then in zip(days, expected)], tail)


def exact(amounts: Sequence[float], follows: Sequence[float], drift: float, swing: float, own: float, tail: float) -> Risk:
    """The true risk in the simulated market, where a stock's log return is follows * N(drift, swing) + N(0, own).

    Treats the holdings together as lognormal, which is exact for one stock and very close for several.
    """
    total = sum(amounts)
    if not total:
        return Risk(0, 0, [0] * len(amounts))
    beta = sum(amount * follow for amount, follow in zip(amounts, follows)) / total
    mean = beta * drift
    variance = (beta * swing) ** 2 + own**2 * sum((amount / total) ** 2 for amount in amounts)
    sd = math.sqrt(variance)
    z = NormalDist().inv_cdf(tail)
    es = total * (1 - math.exp(mean + variance / 2) * NormalDist().cdf(z - sd) / tail)
    # Each holding's share of the variance, which is also its share of the ES when returns are normal.
    shares = [
        amount / total * (follow * beta * swing**2 + own**2 * amount / total) / variance
        for amount, follow in zip(amounts, follows)
    ]
    return Risk(var=total * (1 - math.exp(mean + z * sd)), es=es, parts=[es * share for share in shares])
