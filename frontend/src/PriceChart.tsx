import { useEffect, useMemo, useRef, useState } from 'react'
import { HistogramSeries, LineSeries, LineStyle, createChart, createSeriesMarkers } from 'lightweight-charts'
import type { IPriceLine, ISeriesApi, ISeriesMarkersPluginApi, Time } from 'lightweight-charts'
import { date, millions, money } from './format.ts'
import { monthsBefore } from './stocks.ts'
import type { Price } from './stocks.ts'

const RANGES = [
  { label: '1M', name: '1 month', months: 1 },
  { label: '3M', name: '3 months', months: 3 },
  { label: '6M', name: '6 months', months: 6 },
  { label: '1Y', name: '1 year', months: 12 },
]

/** Needs at least one price. Marks the selected day. */
export function PriceChart({ prices, selected }: { prices: Price[]; selected: string }) {
  const [months, setMonths] = useState(12)
  const [hovered, setHovered] = useState<Price>()
  const last = prices[prices.length - 1]
  const shown = useMemo(() => {
    const from = monthsBefore(prices[prices.length - 1].day, months)
    return prices.filter(({ day }) => day >= from)
  }, [prices, months])
  const marked = prices.find(({ day }) => day === selected)
  const inRange = marked !== undefined && marked.day >= shown[0].day
  const box = useRef<HTMLDivElement>(null)
  const drawn = useRef<{ line: ISeriesApi<'Line'>; bars: ISeriesApi<'Histogram'>; dot: ISeriesMarkersPluginApi<Time>; level: IPriceLine; fit: () => void }>(null)

  useEffect(() => {
    const chart = createChart(box.current!, {
      autoSize: true,
      // The range buttons choose the days, so the wheel and touch keep scrolling the panel.
      handleScroll: false,
      handleScale: false,
      layout: { background: { color: 'transparent' }, textColor: '#d5e0e6', fontFamily: "'Archivo Variable', sans-serif", attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgb(213 224 230 / .12)' } },
      rightPriceScale: { borderVisible: false, entireTextOnly: true, scaleMargins: { top: 0.08, bottom: 0.28 } },
      timeScale: { borderVisible: false, lockVisibleTimeRangeOnResize: true },
    })
    const bars = chart.addSeries(HistogramSeries, { priceScaleId: '', color: 'rgb(127 160 180 / .6)', priceLineVisible: false, lastValueVisible: false })
    bars.priceScale().applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } })
    const line = chart.addSeries(LineSeries, { color: '#ffd3a3', lineWidth: 2, priceLineVisible: false, lastValueVisible: false })
    const level = line.createPriceLine({ price: 0, color: '#fff8ef', lineWidth: 1, lineStyle: LineStyle.Dashed })
    drawn.current = { line, bars, level, dot: createSeriesMarkers(line), fit: () => chart.timeScale().fitContent() }
    chart.subscribeCrosshairMove(({ time }) => setHovered(prices.find(({ day }) => day === time)))
    return () => chart.remove()
  }, [prices])

  useEffect(() => {
    const { line, bars, fit } = drawn.current!
    line.setData(shown.map(({ day, close }) => ({ time: day, value: close })))
    bars.setData(shown.map(({ day, volume }) => ({ time: day, value: volume })))
    fit()
  }, [shown])

  useEffect(() => {
    const { dot, level } = drawn.current!
    // A day before the range would be drawn on the range's first day instead.
    dot.setMarkers(inRange ? [{ time: marked.day, position: 'inBar', shape: 'circle', color: '#fff8ef' }] : [])
    level.applyOptions({ price: marked?.close ?? 0, lineVisible: inRange, axisLabelVisible: inRange })
  }, [marked, inRange])

  const read = hovered ?? marked ?? last
  const full = (day: string) => date(day, { year: 'numeric' })
  return (
    <>
      <fieldset className="ranges">
        <legend className="sr-only">Chart range</legend>
        {RANGES.map(range => (
          <label key={range.label}>
            <input type="radio" name="range" aria-label={range.name} checked={months === range.months} onChange={() => setMonths(range.months)} />
            <span>{range.label}</span>
          </label>
        ))}
      </fieldset>
      <p className="readout">{full(read.day)}: closed at <b>{money(read.close)}</b>, <b>{millions(read.volume)}</b> shares traded{read === marked && !inRange && '. This day is before the range shown.'}</p>
      <div className="chart" ref={box} role="img" aria-label={`Closing prices and volumes from ${full(shown[0].day)}, at ${money(shown[0].close)}, to ${full(last.day)}, at ${money(last.close)}`} />
    </>
  )
}
