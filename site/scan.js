// Reads JSON or Varve strictly, and says where a mistake is. In Varve it also finds
// the pointers. It has no DOM in it, or dependencies.

/** @typedef {{start:number,end:number,to:number[],uses:number}} Line Where a line is, the lines it points to, and how many pointers it has */
/** @typedef {(start:number,end:number,kind:'key'|'string'|'number'|'word'|'pointer',to:number)=>void} OnToken */

const STRING = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
const WORD = /true|false|null/y

/** How a mistake is reported: what's wrong, and the line and column. */
export class ScanError extends Error {
  constructor(message, text, at) {
    const before = text.slice(0, at).split('\n')
    super(`Line ${before.length}, column ${before.at(-1).length + 1}: ${message}`)
  }
}

const parses = text => { try { JSON.parse(text); return true } catch { return false } }

/**
 * No text is both: Varve of more than one line isn't one JSON value, and Varve of one
 * line has nothing to point to, so it's JSON that means the same.
 * @returns {'json'|'varve'}
 */
export function kindOf(text) {
  if (parses(text)) return 'json'
  const lines = text.trimEnd().split('\n')
  return lines.length > 1 && parses(lines[0]) ? 'varve' : 'json'
}

/**
 * @param {string} text
 * @param {OnToken} [on]
 * @returns {{kind:'json'|'varve', lines:Line[], inexact:number}} lines is empty for JSON. inexact counts the numbers JavaScript can't hold exactly
 */
export function scan(text, on = () => {}, kind = kindOf(text)) {
  /** @type {Line[]} */
  const lines = []
  let inexact = 0
  if (kind === 'json') {
    value(0, text.length, /[ \t\r\n]*/y, null)
    return { kind, lines, inexact }
  }
  const last = text.trimEnd().length
  for (let start = 0; start <= last;) {
    const newline = text.indexOf('\n', start)
    const end = newline < 0 || newline > last ? last : newline
    lines.push({ start, end, to: [], uses: 0 })
    start = end + 1
  }
  for (const line of lines) value(line.start, line.end, /[ \t\r]*/y, line)
  return { kind, lines, inexact }

  /** Reads the one value from pos to end. In Varve, line is the line it's on. */
  function value(pos, end, space, line) {
    const fail = (message, at = pos) => { throw new ScanError(message, text, at) }
    const found = () => pos < end ? `found ${JSON.stringify(String.fromCodePoint(text.codePointAt(pos)))}` : `the ${line ? 'line' : 'document'} ends`
    const match = pattern => {
      pattern.lastIndex = pos
      const raw = pattern.exec(text)?.[0]
      if (raw) pos = pattern.lastIndex
      return raw
    }

    function string(kind) {
      const start = pos
      if (!match(STRING)) fail("this string isn't closed, or has a character JSON doesn't allow")
      on(start, pos, kind, 0)
    }

    function number(depth, first) {
      const start = pos
      const raw = match(NUMBER)
      if (!raw) fail(`expected a value, but ${found()}`)
      const number = Number(raw)
      if (!line || !depth) {
        if (!Number.isFinite(number)) fail(`${raw} is too large for a JavaScript number`, start)
        if (/^-?\d{16,}$/.test(raw) && BigInt(raw) !== BigInt(number)) inexact++
        return on(start, pos, 'number', 0)
      }
      const to = first ? Math.abs(number) : number
      if (!lines[to - 1]) fail(`${raw} points to a line, and there's no line ${raw}`, start)
      line.to.push(to)
      lines[to - 1].uses++
      on(start, pos, 'pointer', to)
    }

    function items(close, item) {
      pos++
      match(space)
      if (text[pos] !== close || pos >= end) {
        for (let i = 0; ; i++) {
          item(i)
          match(space)
          if (pos < end && text[pos] === close) break
          if (pos >= end || text[pos] !== ',') fail(`expected , or ${close} but ${found()}`)
          pos++
          match(space)
        }
      }
      pos++
    }

    function item(depth, first) {
      if (pos >= end) fail(`expected a value, but ${found()}`)
      const start = pos
      if (text[pos] === '"') string('string')
      else if (text[pos] === '[') items(']', i => item(depth + 1, i === 0))
      else if (text[pos] === '{') {
        items('}', () => {
          if (text[pos] !== '"') fail(`expected a key, but ${found()}`)
          string('key')
          match(space)
          if (text[pos] !== ':') fail(`expected : after a key, but ${found()}`)
          pos++
          match(space)
          item(depth + 1, false)
        })
      } else if (match(WORD)) on(start, pos, 'word', 0)
      else number(depth, first)
    }

    match(space)
    item(0, false)
    match(space)
    if (pos < end) fail(`the ${line ? 'line' : 'document'} is over, but ${found()}`)
  }
}

/** The lines a version uses: its root, and all that it points to. */
export function reach(lines, root) {
  const reached = new Set([root])
  for (const line of reached) for (const to of lines[line - 1].to) reached.add(to)
  return reached
}

/** About how many characters a document that decodes takes as JSON, which its pointers can make very large. */
export function expandedSize(lines, root) {
  const sizes = new Map()
  const size = n => {
    if (!sizes.has(n)) {
      const { start, end, to } = lines[n - 1]
      sizes.set(n, to.reduce((sum, each) => sum + size(each), end - start))
    }
    return sizes.get(n)
  }
  return size(root)
}
