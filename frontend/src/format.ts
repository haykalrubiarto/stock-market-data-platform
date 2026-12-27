const percent = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 2, signDisplay: 'exceptZero' })
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const money = (value: number) => dollars.format(value)
export const dollarsOnly = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
export const share = (part: number, signDisplay?: 'exceptZero') => part.toLocaleString('en-US', { style: 'percent', signDisplay })
export const change = (value: number | null) => value === null ? '–' : percent.format(value / 100)
export const cap = (value: number) => value >= 999.95e9 ? `$${(value / 1e12).toFixed(2)}T` : `$${(value / 1e9).toFixed(1)}B`
export const millions = (shares: number) => `${(shares / 1e6).toFixed(1)}M`
export const tone = (value: number | null) => !value ? '' : value > 0 ? 'gain' : 'loss'
// The API's days have no time zone. Without UTC, American browsers would show the day before.
export const date = (day: string, options: Intl.DateTimeFormatOptions = {}) =>
  new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...options })
