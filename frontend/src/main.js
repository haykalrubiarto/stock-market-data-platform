import { createCity } from './city.js'
import { marketMove, sessions } from './stocks.js'

const $ = id => document.getElementById(id)
const stockPanel = $('stock'), listPanel = $('list'), listButton = $('open-list'), tip = $('tip')

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const percent = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 2, signDisplay: 'exceptZero' })
const change = value => percent.format(value / 100)
const cap = billions => billions >= 999.995 ? `$${(billions / 1000).toFixed(2)}T` : `$${billions.toFixed(1)}B`
const tone = value => value > 0 ? 'gain' : value < 0 ? 'loss' : ''

let city, day = 'up', visiting = null

function compare(stock, tallest) {
  if (stock === tallest) return 'The tallest building in the city.'
  return `${tallest.name}’s tower is ${(tallest.cap / stock.cap).toFixed(1)} times taller.`
}

function renderStock() {
  const stocks = sessions[day], stock = stocks[visiting]
  $('stock-name').textContent = `${stock.name} (${stock.symbol})`
  $('stock-price').textContent = money.format(stock.price)
  $('stock-change').textContent = change(stock.change)
  $('stock-change').className = tone(stock.change)
  $('stock-cap').textContent = cap(stock.cap)
  $('stock-volume').textContent = `${stock.volume.toFixed(1)}M`
  $('stock-rank').textContent = `${1 + stocks.filter(other => other.cap > stock.cap).length} of ${stocks.length}`
  $('stock-compare').textContent = compare(stock, stocks.reduce((a, b) => a.cap > b.cap ? a : b))
}

function renderList() {
  $('list').querySelector('tbody').replaceChildren(...sessions[day].toSorted((a, b) => b.cap - a.cap).map(stock => {
    const row = document.createElement('tr')
    const button = Object.assign(document.createElement('button'), { textContent: stock.symbol, title: stock.name })
    button.setAttribute('aria-label', `${stock.symbol}, ${stock.name}`)
    button.addEventListener('click', () => visit(sessions[day].indexOf(stock)))
    row.insertCell().append(button)
    row.insertCell().textContent = money.format(stock.price)
    const move = row.insertCell()
    move.textContent = change(stock.change)
    move.className = tone(stock.change)
    row.insertCell().textContent = cap(stock.cap)
    return row
  }))
}

function visit(rank) {
  if (rank === null && visiting === null) return
  visiting = rank
  tip.hidden = true
  city?.visit(rank)
  document.body.classList.toggle('visiting', rank !== null)
  stockPanel.hidden = rank === null
  if (rank === null) return listButton.focus({ preventScroll: true })
  showList(false)
  renderStock()
  $('stock-name').focus({ preventScroll: true })
}

function showList(open) {
  listPanel.hidden = !open
  listButton.setAttribute('aria-expanded', open)
}

function setDay(next) {
  day = next
  city?.setDay(day)
  $('source').textContent = day === 'up'
    ? 'Simulated prices for Dec 24, 2026. None of these figures are real.'
    : 'This sell-off is invented for the prototype. None of its figures are real.'
  renderList()
  if (visiting !== null) renderStock()
}

$('move-up').textContent = change(marketMove(sessions.up))
$('move-down').textContent = change(marketMove(sessions.down))
// Browsers can restore the previous choice on reload.
setDay(document.querySelector('[name=day]:checked').value)
document.querySelectorAll('[name=day]').forEach(input => input.addEventListener('change', () => setDay(input.value)))

listButton.addEventListener('click', () => {
  const open = listPanel.hidden
  if (open) visit(null)
  showList(open)
  if (open) $('list-title').focus({ preventScroll: true })
})
const closeList = () => { showList(false); listButton.focus() }
listPanel.querySelector('.close').addEventListener('click', closeList)
stockPanel.querySelector('.close').addEventListener('click', () => visit(null))
addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  if (!listPanel.hidden) closeList()
  else visit(null)
})

try {
  city = await createCity($('city'), {
    calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
    onPick: visit,
    onHover(rank, event) {
      tip.hidden = rank === null || rank === visiting
      if (tip.hidden) return
      const stock = sessions[day][rank]
      tip.textContent = `${stock.name}  ${money.format(stock.price)}  ${change(stock.change)}`
      const x = Math.min(event.clientX + 16, innerWidth - tip.offsetWidth - 12)
      tip.style.translate = `${x}px ${Math.max(12, event.clientY - 52)}px`
    },
  })
  city.setDay(day)
  if (visiting !== null) city.visit(visiting)
} catch (error) {
  console.error(error)
  $('no-webgl').hidden = false
  document.querySelector('.intro').hidden = true
  showList(true)
}
