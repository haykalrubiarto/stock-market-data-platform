const percent = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 2, signDisplay: 'exceptZero' })
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const money = (value: number) => dollars.format(value)
export const change = (value: number) => percent.format(value / 100)
export const cap = (billions: number) => billions >= 999.995 ? `$${(billions / 1000).toFixed(2)}T` : `$${billions.toFixed(1)}B`
export const tone = (value: number) => value > 0 ? 'gain' : value < 0 ? 'loss' : ''
