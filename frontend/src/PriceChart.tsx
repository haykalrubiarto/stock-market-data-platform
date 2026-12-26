import { useEffect, useMemo, useRef, useState } from 'react'
import { HistogramSeries, LineSeries, createChart } from 'lightweight-charts'
import type { ISeriesApi } from 'lightweight-charts'
import { date, millions, money } from './format.ts'
import { monthsBefore } from './stocks.ts'
import type { Price } from './stocks.ts'

const RANGES = [
  { label: '1M', name: '1 month', months: 1 },
  { label: '3M', name: '3 months', months: 3 },
  { label: '6M', name: '6 months', months: 6 },
  { label: '1Y', name: '1 year', months: 12 },
]

/** Needs at least one price. */
export function PriceChart({ prices }: { prices: Price[] }) {
  const [months, setMonths] = useState(12)
  const [hovered, setHovered] = useState<Price>()
  const last = prices[prices.length - 1]
  const shown = useMemo(() => {
    const from = monthsBefore(prices[prices.length - 1].day, months)
    return prices.filter(({ day }) => day >= from)
  }, [prices, months])
  const box = useRef<HTMLDivElement>(null)
  const drawn = useRef<{ line: ISeriesApi<'Line'>; bars: ISeriesApi<'Histogram'>; fit: () => void }>(null)

  useEffect(() => {
    const chart = createChart(box.current!, {
      autoSize: true,
      // The range buttons choose the days, so the wheel and touch keep scrolling the panel.
      handleScroll: false,
      handleScale: false,
      layout: { background: { color: 'transparent' }, textColor: '#d5e0e6', fontFamily: "'Archivo Variable', sans-serif", attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgb(213 224 230 / .12)' } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.28 } },
      timeScale: { borderVisible: false, lockVisibleTimeRangeOnResize: true },
    })
    const bars = chart.addSeries(HistogramSeries, { priceScaleId: '', color: 'rgb(127 160 180 / .6)', priceLineVisible: false, lastValueVisible: false })
    bars.priceScale().applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } })
    const line = chart.addSeries(LineSeries, { color: '#ffd3a3', lineWidth: 2, priceLineVisible: false })
    drawn.current = { line, bars, fit: () => chart.timeScale().fitContent() }
    chart.subscribeCrosshairMove(({ time }) => setHovered(prices.find(({ day }) => day === time)))
    return () => chart.remove()
  }, [prices])

  useEffect(() => {
    const { line, bars, fit } = drawn.current!
    line.setData(shown.map(({ day, close }) => ({ time: day, value: close })))
    bars.setData(shown.map(({ day, volume }) => ({ time: day, value: volume })))
    fit()
  }, [shown])

  const read = hovered ?? last
  const full = (day: string) => date(day, { year: 'numeric' })
  return (
    <>
      <fieldset className="day ranges">
        <legend className="sr-only">Chart range</legend>
        {RANGES.map(range => (
          <label key={range.label}>
            <input type="radio" name="range" aria-label={range.name} checked={months === range.months} onChange={() => setMonths(range.months)} />
            <span>{range.label}</span>
          </label>
        ))}
      </fieldset>
      <p className="readout">{full(read.day)}: closed at <b>{money(read.close)}</b>, <b>{millions(read.volume)}</b> shares traded</p>
      <div className="chart" ref={box} role="img" aria-label={`Closing prices and volumes from ${full(shown[0].day)}, at ${money(shown[0].close)}, to ${full(last.day)}, at ${money(last.close)}`} />
    </>
  )
}
