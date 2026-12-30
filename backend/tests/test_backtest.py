from xml.etree import ElementTree

import pytest

import backtest


def test_kupiec_and_christoffersen_match_their_published_formulas():
    # 1.96 squared is the 5% point of chi-squared with one degree of freedom.
    assert backtest.chance(1.959964**2) == pytest.approx(0.05, abs=1e-6)
    # Kupiec's 95% non-rejection region for a 1% tail: fewer than 7 breaches in 255 days, and 4 < N < 17 in 1,000.
    for hits, days, passes in ((6, 255, True), (7, 255, False), (4, 1000, False), (5, 1000, True), (16, 1000, True), (17, 1000, False)):
        assert (backtest.kupiec([True] * hits + [False] * (days - hits), 0.01) > 0.05) is passes
    spread = ([True] + [False] * 19) * 50
    clustered = [True] * 50 + [False] * 950
    assert backtest.christoffersen(clustered) < 0.001 < backtest.christoffersen(spread[1:])


def test_a_simulated_year_repeats_and_its_answer_key_is_right():
    assert backtest.simulated(1) == backtest.simulated(1)
    years = [backtest.simulated(seed)[2] for seed in range(40)]
    # 10,000 days: about 100 breaches of the true 99% VaR, give or take four standard deviations.
    assert sum(year["exact"] for year in years) == pytest.approx(100, abs=40)


def test_the_chart_is_a_valid_picture_with_every_year_and_the_right_ranges():
    drawn = backtest.chart({"historical": {2006: 16, 2007: 20, 2008: 31}, "weighted": {2006: 16, 2007: 13, 2008: 12}})
    picture = ElementTree.fromstring(drawn)
    lines = picture.findall("{http://www.w3.org/2000/svg}polyline")
    assert [len(line.attrib["points"].split()) for line in lines] == [3, 3]
    words = "".join(picture.itertext())
    assert "Historical: 16 to 31 a year" in words and "Weighted: 12 to 16 a year" in words and "about 13" in words
