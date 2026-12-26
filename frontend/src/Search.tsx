import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useApi } from './api.ts'

interface Match { symbol: string; name: string }

export function Search({ onPick }: { onPick: (symbol: string) => void }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const query = text.trim()
  const { data: matches, error, retry } = useApi<Match[]>(query ? `/api/stocks?q=${encodeURIComponent(query)}` : null)
  const showing = open && query !== ''

  function pick(symbol: string) {
    setText('')
    setOpen(false)
    onPick(symbol)
  }

  function move(step: number) {
    if (!matches?.length) return
    const next = (active + step + matches.length) % matches.length
    setActive(next)
    document.getElementById(`match-${next}`)?.scrollIntoView({ block: 'nearest' })
  }

  function onKeyDown(event: KeyboardEvent) {
    // While an input method is composing, these keys belong to it.
    if (!showing || event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') move(1)
    else if (event.key === 'ArrowUp') move(-1)
    else if (event.key === 'Enter' && matches?.length) pick(matches[active].symbol)
    else if (event.key === 'Escape') {
      setText('')
      event.stopPropagation() // Otherwise the page would also leave the building.
    } else return
    event.preventDefault()
  }

  return (
    <div className="search" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
      <input
        role="combobox"
        aria-label="Find a stock by ticker or name"
        aria-autocomplete="list"
        aria-expanded={showing && !!matches?.length}
        aria-controls="matches"
        aria-activedescendant={showing && matches?.length ? `match-${active}` : undefined}
        placeholder="Ticker or company"
        autoComplete="off"
        spellCheck={false}
        maxLength={100}
        value={text}
        onChange={event => { setText(event.target.value); setActive(0); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {showing && (
        <div className="results">
          {!matches && !error && <p role="status">Searching…</p>}
          {matches?.length === 0 && <p role="status">No stocks match “{query}”.</p>}
          {error && (
            <>
              <p role="alert">Search isn’t answering.</p>
              <button className="retry" onClick={retry}>Try again</button>
            </>
          )}
          {!!matches?.length && (
            <ul id="matches" role="listbox" aria-label="Matching stocks">
              {matches.map(({ symbol, name }, i) => (
                // Preventing the press keeps the focus in the box until the click lands.
                <li key={symbol} id={`match-${i}`} role="option" aria-selected={i === active} onPointerMove={() => setActive(i)} onMouseDown={event => event.preventDefault()} onClick={() => pick(symbol)}>
                  <b>{symbol}</b> {name}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
