import { expect, test } from 'bun:test';
import { decode, encode } from './varve.ts';
// @ts-ignore: plain JavaScript
import { expandedSize, kindOf, reach, scan } from './site/scan.js';

test("the site's copies are current", () => {
  const { exitCode, stderr } = Bun.spawnSync(
    [process.execPath, 'scripts/sync-site.ts', '--check'],
    { cwd: import.meta.dir },
  );
  expect(stderr.toString()).toBe('');
  expect(exitCode).toBe(0);
});

const files = ['a', 'b', 'c'].map((name, i) => ({
  name,
  type: 'x',
  size: i,
  ok: true,
}));

test('scan finds the pointers, and what each version uses', () => {
  const base = encode({ files });
  const text = encode({ files: files.slice(1) }, { base });
  const { kind, lines } = scan(text);
  expect(kind).toBe('varve');
  expect(lines.map((line: any) => text.slice(line.start, line.end))).toEqual(
    text.split('\n'),
  );
  // Without the lines a version doesn't use, it still decodes
  for (const root of [base.split('\n').length, lines.length]) {
    const uses = reach(lines, root);
    const rest = text
      .split('\n')
      .map((line, i) => (uses.has(i + 1) ? line : 'unused'));
    expect(decode(rest.join('\n'), root)).toEqual(decode(text, root));
  }
});

test('JSON and Varve are told apart', () => {
  const value = { files };
  expect(kindOf(JSON.stringify(value))).toBe('json');
  expect(kindOf(JSON.stringify(value, null, 2))).toBe('json');
  expect(kindOf('[1,\n2')).toBe('json');
  expect(kindOf(encode(value))).toBe('varve');
  expect(kindOf(`${encode(value).replaceAll('\n', '\r\n')}\r\n`)).toBe('varve');
  // Varve of one line means the same as JSON
  for (const one of ['a', 5, null, [], {}, ['a', true]])
    expect(encode(one)).toBe(JSON.stringify(one));
});

test('expandedSize sees how large shared lines make a document', () => {
  const text = [
    '"0123456789"',
    ...Array.from({ length: 40 }, (_, i) => `[${i + 1},${i + 1}]`),
  ].join('\n');
  const { lines } = scan(text);
  expect(expandedSize(lines, lines.length)).toBeGreaterThan(1e12);
});

for (const [text, message] of [
  ['', 'Line 1, column 1: expected a value, but the document ends'],
  ['[1 2]', 'column 4: expected , or ]'],
  ['[1,]', 'column 4: expected a value'],
  ['{"a":1', 'column 7: expected , or }'],
  ['{\n  a: 1\n}', 'Line 2, column 3: expected a key'],
  ['[01]', 'column 3'],
  ['["a]', "isn't closed"],
  ['[] []', 'the document is over'],
  ['1e999', 'too large'],
  ['1\n[1,3]', "Line 2, column 4: 3 points to a line, and there's no line 3"],
  ['1\n[0]', 'no line 0'],
  ['1\n[1,-1]', 'no line -1'],
  ['1\n[1.5]', 'no line 1.5'],
  ['1\n\n[1]', 'Line 2, column 1: expected a value, but the line ends'],
  ['1\n[1', 'Line 2, column 3: expected , or ] but the line ends'],
  ['1\n[\n1]', 'Line 2, column 2: expected a value, but the line ends'],
]) {
  test(`scan refuses ${JSON.stringify(text)}`, () => {
    expect(() => scan(text)).toThrow(message);
  });
}

test('scan counts numbers that lose digits', () => {
  expect(scan('[9007199254740993,9007199254740992,12]').inexact).toBe(1);
});
