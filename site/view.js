// Shows JSON and Varve in colour, Varve as a listing with its line numbers, and links
// each pointer to its line.
import { scan } from '/scan.js'

const MAX = 200_000 // Characters past which text is left plain, to stay quick
export const escapeHtml = text => text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])

/** The text as HTML, or null when it doesn't scan or is long. */
function paint(text) {
  if (text.length > MAX) return null
  const html = []
  let at = 0
  const plain = to => { html.push(escapeHtml(text.slice(at, to))); at = to }
  try {
    scan(text, (start, end, kind, to) => {
      plain(start)
      html.push(`<span class="${kind}"${to ? ` data-to="${to}"` : ''}>${escapeHtml(text.slice(start, end))}</span>`)
      at = end
    })
  } catch { return null }
  plain(text.length)
  return html.join('')
}

export const colour = text => paint(text) ?? escapeHtml(text)

/** Varve as numbered rows. notes holds a remark for each line, if there are any. */
export function listing(text, notes = []) {
  return colour(text).split('\n').map((line, i) =>
    `<div class="row" data-line="${i + 1}"><span>${line}${notes[i] ? ` <i class="remark">${escapeHtml(notes[i])}</i>` : ''}</span></div>`).join('')
}

/** Points out the line a pointer means, under the mouse or on a tap. describe(line) says what's there. */
export function linkPointers(box, describe, say) {
  let lit = null
  const light = target => {
    const hit = target?.closest?.('[data-to]')
    const to = hit && box.contains(hit) ? hit.dataset.to : null
    if (to === lit) return
    lit = to
    for (const old of box.querySelectorAll('.lit')) old.classList.remove('lit')
    if (to === null) return say('')
    for (const each of box.querySelectorAll(`[data-line="${to}"], [data-to="${to}"]`)) each.classList.add('lit')
    const text = describe(Number(to))
    say(`Line ${to} is ${text.length > 90 ? `${text.slice(0, 90)}…` : text}`)
  }
  box.addEventListener('pointerover', event => light(event.target))
  box.addEventListener('click', event => {
    light(event.target)
    if (lit) box.querySelector(`[data-line="${lit}"]`)?.scrollIntoView({ block: 'nearest' })
  })
  box.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') light(null) })
  return () => { lit = null; say('') }
}

/** Colours a textarea as it's typed in: its own text is clear, over a <pre> of the same shape. */
export function editable(area) {
  const box = document.createElement('div')
  box.className = 'editor'
  const pre = document.createElement('pre')
  pre.setAttribute('aria-hidden', 'true')
  area.replaceWith(box)
  box.append(pre, area)
  const scroll = () => { pre.scrollTop = area.scrollTop; pre.scrollLeft = area.scrollLeft }
  const repaint = () => {
    pre.innerHTML = `${colour(area.value)}\n`
    scroll()
  }
  area.addEventListener('input', repaint)
  area.addEventListener('scroll', scroll)
  repaint()
  return repaint
}
