import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { decode, encode } from './varve.ts';

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const lineCount = (text: string) => text.split('\n').length;

// Small random values, the same ones on every run
let seed = 1;
function random(n: number): number {
  seed = (seed * 48271) % 2147483647;
  return seed % n;
}
function randomValue(depth = 0): unknown {
  switch (random(depth > 3 ? 4 : 7)) {
    case 0:
      return [null, true, false][random(3)];
    case 1:
    case 2:
      return ['a', 'b,c', 'constructor', '', '1', 'é\n'][random(6)];
    case 3:
      return [0, 1, -5, 1.5, 1e21, 100][random(6)];
    case 4:
      return Array.from({ length: random(5) }, () => randomValue(depth + 1));
    default: {
      const keys = ['a', 'b', 'a,b', '', '__proto__', 'constructor', 'type'];
      return Object.fromEntries(
        Array.from({ length: random(7) }, () => [
          keys[random(keys.length)],
          randomValue(depth + 1),
        ]),
      );
    }
  }
}

test('the fixture decodes to its JSON', () => {
  expect(decode(fixture('baby-outputs-tree.vrv'))).toEqual(
    JSON.parse(fixture('baby-outputs-tree.json')),
  );
});

test("the README's example decodes to its JSON", () => {
  const readme = readFileSync(new URL('README.md', import.meta.url), 'utf8');
  const part = readme.slice(readme.indexOf('### Full Serialization Doc'));
  const [, json] = part.match(/```json\n([^`]+)```/) ?? [];
  const [, varve] = part.match(/```jsonc\n([^`]+)```/) ?? [];
  expect(decode(varve.replace(/ +\/\/ .*$/gm, ''))).toEqual(JSON.parse(json));
});

test('values survive, at every threshold', () => {
  for (let i = 0; i < 1500; i++) {
    const value = randomValue();
    const text = encode(value, {
      objectThreshold: random(5),
      arrayThreshold: random(5),
      stringThreshold: random(5),
    });
    expect(JSON.stringify(decode(text))).toBe(JSON.stringify(value));
  }
});

test('versions append, and the ones before stay readable', () => {
  for (let i = 0; i < 300; i++) {
    let text = '';
    const roots: [number, string][] = [];
    for (let version = 0; version < 4; version++) {
      const value = randomValue();
      const next = encode(value, { base: text });
      // The value that's already last adds nothing
      if (text && next !== text) {
        expect(next.startsWith(`${text}\n`)).toBe(true);
      }
      text = next;
      roots.push([lineCount(text), JSON.stringify(value)]);
    }
    for (const [root, json] of roots) {
      expect(JSON.stringify(decode(text, root))).toBe(json);
    }
  }
});

test('a small change adds few lines', () => {
  const files = Array.from({ length: 50 }, (_, i) => ({
    path: `${i}.js`,
    type: 'text/javascript',
    size: 100 + i,
    hash: `h${i}`,
  }));
  const base = encode({ files });
  files[7] = { ...files[7], hash: 'changed' };
  // The file, the list and the root
  expect(lineCount(encode({ files }, { base }))).toBe(lineCount(base) + 3);
});

for (const [text, message] of [
  ['[2]', "Line 1 points to line 2, which isn't there"],
  ['[1]', 'which contains it'],
  ['[2]\n[1]', 'which contains it'],
  ['1\n{"a":0}', "line 0, which isn't there"],
  ['1\n{"a":1.5}', "line 1.5, which isn't there"],
  ['1\n[-1,true]', "isn't a list of strings"],
  ['["a","b"]\n[-1,true]', 'needs 2 values for the keys on line 1, but has 1'],
  ['nope\n[1]', "Line 1 isn't valid JSON"],
]) {
  test(`decode refuses ${JSON.stringify(text)}`, () => {
    expect(() => decode(text)).toThrow(message);
  });
}
