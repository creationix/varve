// The converter. Everything happens in the page: no document leaves it.
import { decode, encode } from '/lib/varve.ts'
import { expandedSize, scan } from '/scan.js'
import { colour, editable, linkPointers, listing } from '/view.js'

const $ = id => document.getElementById(id)
const input = $('input')
const status = $('status')
const MAX_FILE = 20_000_000
const MAX_LINK = 8_000 // Characters of a link
const MAX_JSON = 100_000_000 // Characters a Varve document's pointers may expand to
const MAX_SHOWN = 200_000
const MAX_ROWS = 500
const STORE = 'varve-converter'
const EXAMPLE = `{
  "version": 1,
  "children": [
    { "type": "directory", "name": "add-ons", "children": [
      { "type": "file", "name": "index.html", "contentType": "text/html; charset=utf-8" }
    ] },
    { "type": "directory", "name": "bugs-and-requests", "children": [
      { "type": "file", "name": "index.html", "contentType": "text/html; charset=utf-8" }
    ] }
  ]
}`

let name = 'document'
/** @type {{value:unknown,varve:string,inexact:number}|null} */
let result = null

const repaint = editable(input)
const resetPointers = linkPointers($('output'), line => JSON.stringify(decode(result.varve, line)), text => { $('said').textContent = text })
const view = () => document.querySelector('[name=view]:checked').value
const size = text => new TextEncoder().encode(text).length
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`

function fail(message) {
  status.textContent = message
  status.classList.add('error')
}

function update() {
  result = null
  status.classList.remove('error')
  try {
    if (!input.value.trim()) throw new Error('Type or paste JSON or Varve, or open a file')
    const { kind, lines, inexact } = scan(input.value)
    const value = kind === 'varve' ? decode(input.value) : JSON.parse(input.value)
    if (kind === 'varve' && expandedSize(lines, lines.length) > MAX_JSON) throw new RangeError()
    const varve = encode(value)
    const [before, after] = [size(JSON.stringify(value)), size(varve)]
    result = { value, varve, inexact }
    const read = kind === 'varve' ? `Read as Varve, from its root on line ${lines.length.toLocaleString()}. ` : ''
    status.textContent = `${read}${plural(before, 'byte')} as compact JSON, ${after.toLocaleString()} as Varve (${Math.round(after / before * 100)}%)`
  } catch (error) {
    result = null
    fail(error instanceof RangeError ? 'This document is too large or too deeply nested to convert here' : error.message)
  }
  show()
  remember()
}

/** What the view, Copy and Save give. The Reused view gives the Varve it's about. */
function text() {
  if (view() === 'json') return JSON.stringify(result.value, null, $('indent').checked ? 2 : 0)
  return result.varve
}

function show() {
  const reused = view() === 'reused'
  resetPointers()
  $('result').hidden = !result
  $('output').hidden = reused
  $('output').classList.toggle('paper', view() === 'varve')
  $('reused').hidden = !reused
  $('indent-row').hidden = view() !== 'json'
  $('inexact').hidden = !result?.inexact
  $('save').textContent = view() === 'json' ? 'Save .json' : 'Save .vrv'
  for (const id of ['copy', 'save', 'share']) $(id).disabled = !result
  if (!result) return
  if (result.inexact) $('inexact').textContent = `${plural(result.inexact, 'number')} in this document had more digits than JavaScript keeps, and lost some.`
  if (reused) return showReused()
  const whole = text()
  if (whole.length > MAX_SHOWN) $('output').textContent = `${whole.slice(0, MAX_SHOWN)}\n… Copy or save to get the rest`
  else $('output').innerHTML = view() === 'varve' ? listing(whole) : colour(whole)
}

function showReused() {
  const rows = scan(result.varve, undefined, 'varve').lines
    .map((line, index) => ({ ...line, number: index + 1 }))
    .filter(line => line.uses > 1)
    .sort((a, b) => b.uses - a.uses || a.number - b.number)
  const body = $('reused').tBodies[0]
  body.replaceChildren()
  const add = (...cells) => {
    const row = body.insertRow()
    for (const cell of cells) row.insertCell().textContent = cell
  }
  for (const { number, uses, start, end } of rows.slice(0, MAX_ROWS)) {
    const line = result.varve.slice(start, Math.min(end, start + 200))
    add(number.toLocaleString(), uses.toLocaleString(), end - start > 200 ? `${line}…` : line)
  }
  if (!rows.length) add('', '', 'No line is used more than once in this document')
  if (rows.length > MAX_ROWS) add('', '', `${(rows.length - MAX_ROWS).toLocaleString()} more, used less often`)
}

// What's in the box outlives a reload, as when the site is updated
const state = () => ({ view: view(), indent: $('indent').checked, input: input.value })
function remember() {
  try { sessionStorage.setItem(STORE, JSON.stringify(state())) } catch {}
}
function restore(saved) {
  for (const radio of document.querySelectorAll('[name=view]')) radio.checked = radio.value === saved.view
  if (!document.querySelector('[name=view]:checked')) document.querySelector('[name=view]').checked = true
  $('indent').checked = saved.indent !== false
  input.value = String(saved.input ?? '')
  repaint()
}

function toBase64Url(text) {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromBase64Url = text => new TextDecoder().decode(
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))

/** A link holds the document after its #, which browsers don't send to the server. */
function fromLink() {
  if (!location.hash.startsWith('#d=')) return false
  try {
    restore(JSON.parse(fromBase64Url(location.hash.slice(3))))
    history.replaceState(null, '', location.pathname)
    return true
  } catch { return false }
}

async function openFile(file) {
  if (!file) return
  if (file.size > MAX_FILE) return fail('Files up to 20 MB can be opened here. The library takes larger ones.')
  try {
    input.value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch { return fail(`${file.name} isn't a text file`) }
  repaint()
  name = file.name.replace(/\.[^.]*$/, '') || 'document'
  update()
}

async function copy(button, value) {
  const was = button.dataset.label ??= button.textContent
  try {
    await navigator.clipboard.writeText(value)
    button.textContent = 'Copied'
  } catch {
    button.textContent = "Couldn't copy"
  }
  setTimeout(() => { button.textContent = was }, 1500)
}

let timer = 0
input.addEventListener('input', () => {
  clearTimeout(timer)
  timer = setTimeout(update, input.value.length > 100_000 ? 600 : 100)
})
for (const radio of document.querySelectorAll('[name=view]')) radio.addEventListener('change', () => { show(); remember() })
$('indent').addEventListener('change', () => { show(); remember() })
$('open').addEventListener('click', () => $('file').click())
$('file').addEventListener('change', event => { void openFile(event.target.files[0]); event.target.value = '' })
$('copy').addEventListener('click', event => { void copy(event.currentTarget, text()) })
$('share').addEventListener('click', event => {
  const data = toBase64Url(JSON.stringify(state()))
  if (data.length > MAX_LINK) return fail('This document is too large for a link. Save the file instead.')
  void copy(event.currentTarget, `${location.origin}/convert#d=${data}`)
})
$('save').addEventListener('click', () => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text()], { type: 'application/octet-stream' }))
  link.download = `${name}.${view() === 'json' ? 'json' : 'vrv'}`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
})

const drop = $('drop')
addEventListener('dragover', event => { event.preventDefault(); drop.classList.add('dropping') })
addEventListener('dragleave', event => { if (!event.relatedTarget) drop.classList.remove('dropping') })
addEventListener('drop', event => {
  event.preventDefault()
  drop.classList.remove('dropping')
  void openFile(event.dataTransfer.files[0])
})
addEventListener('hashchange', () => { if (fromLink()) update() })

// A new version of the site waits while someone is typing, or has a document too large to keep
const updates = window.appUpdate
const kept = () => { try { return JSON.parse(sessionStorage.getItem(STORE)).input === input.value } catch { return false } }
updates?.addEventListener('updatefound', event => { if (document.activeElement === input || !kept()) event.preventDefault() })
input.addEventListener('blur', () => { if (updates?.waiting) { remember(); if (kept()) void updates.reload() } })

if (!fromLink()) {
  let saved = null
  try { saved = JSON.parse(sessionStorage.getItem(STORE)) } catch {}
  restore(saved ?? { view: 'varve', input: EXAMPLE })
}
update()
