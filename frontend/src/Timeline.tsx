import { useEffect, useEffectEvent, useState } from 'react'
import type { MouseEvent } from 'react'
import { change, date } from './format.ts'
import type { MarketDay } from './stocks.ts'

/** Goes through the year by hand, or by itself. */
export function Timeline({ days, at, onChange }: { days: MarketDay[]; at: number; onChange: (at: number) => void }) {
  const [playing, setPlaying] = useState(false)
  const last = days.length - 1
  const day = date(days[at].day, { year: 'numeric' }), moved = change(days[at].change)

  const next = useEffectEvent(() => {
    if (at < last) onChange(at + 1)
    else setPlaying(false)
  })
  useEffect(() => {
    if (!playing) return
    // A year in about a minute. With reduced motion the city jumps between days, so it goes slower.
    const pace = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1000 : 250
    const timer = setInterval(() => next(), pace)
    const onLeave = () => { if (document.hidden) setPlaying(false) }
    document.addEventListener('visibilitychange', onLeave)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onLeave)
    }
  }, [playing])

  // Screen readers read out a slider's every change while it has the focus. So playing takes the focus away from it,
  // the Tab key passes it by, and going to it anyway pauses.
  function toggle(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus()
    if (!playing && at === last) onChange(0)
    setPlaying(!playing)
  }

  return (
    <div className="time">
      <button aria-label={playing ? 'Pause' : 'Play the year'} onClick={toggle}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d={playing ? 'M3 2h4v12H3zM9 2h4v12H9z' : 'M3 1.5l11 6.5-11 6.5z'} /></svg>
      </button>
      <input
        type="range"
        aria-label="Market day"
        aria-valuetext={`${day}, ${moved}`}
        tabIndex={playing ? -1 : undefined}
        onFocus={() => setPlaying(false)}
        max={last}
        value={at}
        onChange={event => {
          setPlaying(false)
          onChange(Number(event.target.value))
        }}
      />
      <p>{day} <b>{moved}</b></p>
    </div>
  )
}
