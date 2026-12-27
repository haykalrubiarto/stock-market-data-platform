import { useState } from 'react'
import type { PointerEvent } from 'react'
import { useApi } from './api.ts'
import { date, dollarsOnly, share } from './format.ts'
import type { Level, RiskDay, RiskYear } from './stocks.ts'

const LEVELS: Record<Level, { odds: string; rate: number }> = { 95: { odds: '1 day in 20', rate: 0.05 }, 99: { odds: '1 day in 100', rate: 0.01 } }
const METHODS = [
  { key: 'exact', name: 'True risk' },
  { key: 'weighted', name: 'Weighted' },
  { key: 'historical', name: 'Historical' },
] as const
const WIDTH = 400, HEIGHT = 150, TOP = 8

/** What the holdings could lose in a day, after the selected day. Make a new one when the amounts change; the level is kept outside, to outlast it. */
export function RiskPanel({ day, level, onLevel }: { day: string; level: Level; onLevel: (level: Level) => void }) {
  const { data, error, retry } = useApi<RiskYear>('/api/risk')
  const [hovered, setHovered] = useState<RiskDay>()
  if (data?.symbols.length === 0) return null

  const shown = hovered ?? data?.days.find(risk => risk.day === day)
  return (
    <section className="risk" aria-labelledby="risk-title">
      <h3 id="risk-title">What could it lose in a day?</h3>
      {error ? (
        <><p role="alert">The risk didn’t load.</p><button className="retry" onClick={retry}>Try again</button></>
      ) : !data ? <p role="status">Working out the risk…</p> : !data.days.length ? (
        <p className="empty">This needs 100 days of prices.</p>
      ) : (
        <>
          <fieldset className="ranges">
            <legend className="sr-only">Confidence level</legend>
            {(['95', '99'] as const).map(choice => (
              <label key={choice}>
                <input type="radio" name="level" checked={level === choice} onChange={() => onLevel(choice)} />
                <span>{choice}%</span>
              </label>
            ))}
          </fieldset>
          {shown ? <Figures risk={shown} level={level} /> : (
            <p className="empty">This needs 100 days of prices. Move the slider to {date(data.days[0].day, { year: 'numeric' })} or later.</p>
          )}
          <RiskChart days={data.days} level={level} marked={shown} onHover={setHovered} />
          {shown && <Sources symbols={data.symbols} parts={shown.weighted[level].parts} />}
        </>
      )}
    </section>
  )
}

function Figures({ risk, level }: { risk: RiskDay; level: Level }) {
  const { var: atRisk, es } = risk.weighted[level]
  const truth = risk.exact?.[level]
  return (
    <>
      <p>
        After {date(risk.day)}, about {LEVELS[level].odds} should lose more than <b>{dollarsOnly(atRisk)}</b>, and <b>{dollarsOnly(es)}</b> on average when it does.
      </p>
      <table className="stocks">
        <thead><tr><th scope="col">Method</th><th scope="col">VaR</th><th scope="col">Shortfall</th>{truth && <th scope="col">VaR error</th>}</tr></thead>
        <tbody>
          {METHODS.map(({ key, name }) => {
            const found = risk[key]?.[level]
            return found && (
              <tr key={key}>
                <th scope="row"><i className={key} />{name}</th>
                <td>{dollarsOnly(found.var)}</td>
                <td>{dollarsOnly(found.es)}</td>
                {truth && <td>{key === 'exact' ? '–' : share(found.var / truth.var - 1, 'exceptZero')}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
      {truth && <p className="rule">These prices are simulated, so the true risk is known and each method can be marked against it.</p>}
    </>
  )
}

function RiskChart({ days, level, marked, onHover }: { days: RiskDay[]; level: Level; marked?: RiskDay; onHover: (day?: RiskDay) => void }) {
  const methods = METHODS.filter(({ key }) => days[0][key])
  const top = Math.max(...days.flatMap(day => [day.loss ?? 0, ...methods.map(({ key }) => day[key]![level].var)])) || 1
  const step = WIDTH / days.length
  const x = (at: number) => (at + 0.5) * step
  const y = (loss: number) => HEIGHT - loss / top * (HEIGHT - TOP)
  const passed = (day: RiskDay) => day.loss !== null && day.loss > day.weighted[level].var
  const known = days.filter(({ loss }) => loss !== null)
  const count = known.filter(passed).length
  const expected = known.length * LEVELS[level].rate

  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const at = Math.floor((event.clientX - box.left) / box.width * days.length)
    onHover(days[Math.min(days.length - 1, Math.max(0, at))])
  }
  return (
    <figure>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" onPointerMove={point} onPointerDown={point} onPointerLeave={() => onHover()}
        aria-label={`Daily losses against the VaR estimates, ${date(days[0].day, { year: 'numeric' })} to ${date(days[days.length - 1].day, { year: 'numeric' })}`}
      >
        {marked && <rect className="marked" x={days.indexOf(marked) * step} width={step} height={HEIGHT} />}
        {days.map((day, at) => day.loss !== null && day.loss > 0 && (
          <rect key={day.day} className={passed(day) ? 'passed' : 'lost'} x={at * step + step * 0.15} width={step * 0.7} y={y(day.loss)} height={HEIGHT - y(day.loss)} />
        ))}
        {methods.toReversed().map(({ key }) => (
          <polyline key={key} className={key} points={days.map((day, at) => `${x(at)},${y(day[key]![level].var)}`).join(' ')} />
        ))}
      </svg>
      <p className="ends"><span>{date(days[0].day)}</span><span>Top: {dollarsOnly(top)}</span><span>{date(days[days.length - 1].day)}</span></p>
      <figcaption className="rule">
        Lines are each method’s VaR, and bars are the next day’s loss. It passed the weighted VaR on <b>{count} of {known.length} days</b> (<i className="passed" />red bars), when about {expected.toFixed(expected < 10 ? 1 : 0)} are expected.
      </figcaption>
    </figure>
  )
}

function Sources({ symbols, parts }: { symbols: string[]; parts: number[] }) {
  const total = parts.reduce((sum, part) => sum + part, 0)
  if (total <= 0) return null
  const ranked = symbols.map((symbol, at) => ({ symbol, part: parts[at] / total })).toSorted((a, b) => b.part - a.part)
  return (
    <>
      <h4>Where the shortfall comes from</h4>
      <ul className="sources">
        {ranked.slice(0, 5).map(({ symbol, part }) => (
          <li key={symbol}><span>{symbol}</span><i style={{ width: `${Math.min(100, Math.max(0, part * 100))}%` }} /><b>{share(part)}</b></li>
        ))}
      </ul>
      {ranked.length > 5 && <p className="rule">And {ranked.length - 5} more.</p>}
    </>
  )
}
