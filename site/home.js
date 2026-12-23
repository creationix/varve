// The home page's example: a document whose versions are printed one after the
// other. The newest is what's in the box, as it's typed.
import { decode, encode } from '/lib/varve.ts'
import { reach, scan } from '/scan.js'
import { editable, linkPointers, listing } from '/view.js'

const $ = id => document.getElementById(id)
const input = $('try')
const hint = $('said').textContent
const file = (path, type, size, hash) => ({ path, type, size, hash })
const release = (version, siteCss) => ({
  version,
  files: [
    file('index.html', 'text/html', 4180, 'b71e'),
    file('about.html', 'text/html', 2090, '03fd'),
    siteCss,
  ],
})
const print = value => `{ "version": ${value.version},\n  "files": [\n${value.files.map(each => `    ${JSON.stringify(each)}`).join(',\n')} ] }`

let kept = encode(release(1, file('site.css', 'text/css', 960, '5ac2')))
const roots = [countLines(kept)] // Of the versions that are kept
let text = kept
let shown = 0 // The version being looked at, from 0: the last is the draft's

function countLines(document) { return document.split('\n').length }
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

const reset = linkPointers($('paper'), line => JSON.stringify(decode(text, line)), said => { $('said').textContent = said || hint })

function draw() {
  const all = [...roots, countLines(text)]
  const { lines } = scan(text, undefined, 'varve')
  const uses = reach(lines, all[shown])
  $('paper').innerHTML = listing(text)
  for (const row of $('paper').children) {
    const line = Number(row.dataset.line)
    row.classList.toggle('unused', !uses.has(line))
    row.classList.toggle('root', line === all[shown])
    if (roots.includes(line - 1)) row.classList.add('tear')
  }
  $('versions').replaceChildren(...all.map((root, i) => {
    const label = document.createElement('label')
    const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'version', checked: i === shown })
    radio.addEventListener('change', () => { shown = i; draw(); $('versions').children[i].firstChild.focus() })
    const name = document.createElement('span')
    name.textContent = `Version ${i + 1}: line ${root}`
    label.append(radio, name)
    return label
  }))
  const added = all.at(-1) - roots.at(-1)
  $('size').textContent = shown < roots.length
    ? `Version ${shown + 1} starts from line ${all[shown]}, and none of its lines have changed.`
    : added ? `Version ${shown + 1} adds ${plural(added, 'line')} and uses ${plural(uses.size - added, 'line')} from before.`
    : `Nothing is different from version ${shown}, so there's nothing to add.`
  $('size').classList.remove('error')
  $('keep').disabled = !added
  $('keep').textContent = `Keep it, and start version ${all.length + 1}`
  reset()
}

function update() {
  try {
    scan(input.value, undefined, 'json')
    text = encode(JSON.parse(input.value), { base: kept })
    shown = roots.length
    draw()
  } catch (error) {
    $('size').textContent = error.message
    $('size').classList.add('error')
    $('keep').disabled = true
  }
}

input.value = print(release(2, file('site.css', 'text/css', 1012, 'e904')))
editable(input)
input.addEventListener('input', update)
$('keep').addEventListener('click', () => {
  kept = text
  roots.push(countLines(kept))
  update()
  input.focus()
})
update()
$('version').textContent = document.querySelector('meta[name="version"]')?.content ?? ''
