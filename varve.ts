interface EncodeOptions {
  objectThreshold?: number; // threshold for inline objects vs. own line
  arrayThreshold?: number; // threshold for inline arrays vs. own line
  stringThreshold?: number; // threshold for inline strings vs. own line
  base?: string; // an earlier version's document: its lines are kept, and new ones go after them
}

export function encode(value: unknown, opts: EncodeOptions = {}): string {
  const objectThreshold = opts.objectThreshold ?? 4;
  const arrayThreshold = opts.arrayThreshold ?? 1;
  const stringThreshold = opts.stringThreshold ?? 2;

  const lines: string[] = [];
  const seenLines: Record<string, number> = {};
  // Map from object to it's shape key
  const duplicatedShapes = new Map<unknown, string>();
  const shapeCounts: Record<string, number> = {};
  const stringCounts: Record<string, number> = {};
  if (opts.base) {
    for (const line of splitLines(opts.base)) {
      seenLines[line] ??= lines.length + 1;
      lines.push(line);
    }
  }
  const baseLength = lines.length;
  findDuplicates(value);

  // The root is always the last line, even when the base already has its value
  const root = write(value);
  if (root !== lines.length) lines.push(lines[root - 1]);
  return lines.join('\n');

  function findDuplicates(val: unknown): void {
    if (typeof val === 'string') {
      stringCounts[val] = (stringCounts[val] || 0) + 1;
    } else if (val && typeof val === 'object') {
      if (Array.isArray(val)) {
        val.forEach(findDuplicates);
      } else {
        let shape = duplicatedShapes.get(val);
        if (!shape) {
          shape = Object.keys(val).join(',');
          duplicatedShapes.set(val, shape);
        }
        shapeCounts[shape] = (shapeCounts[shape] || 0) + 1;
        for (const child of Object.values(val)) {
          findDuplicates(child);
        }
      }
    }
  }

  function pushLine(line: string): number {
    let index = seenLines[line];
    if (index === undefined) {
      index = lines.push(line);
      seenLines[line] = index;
    }
    return index;
  }

  function encodeItem(item: unknown): string {
    // Always encode numbers on own line to avoid ambiguity
    // A number inside an array or object is always a line reference
    if (typeof item === 'number') {
      return JSON.stringify(write(item));
    }
    if (item && typeof item === 'object') {
      if (Array.isArray(item)) {
        if (item.length >= arrayThreshold) {
          // Non-empty arrays should be on own line to enable random access and deduplication
          return JSON.stringify(write(item));
        }
        return encodeArray(item);
      }
      if (Object.keys(item).length >= objectThreshold) {
        // Non-empty objects should be on own line to enable random access and deduplication
        return JSON.stringify(write(item));
      }
      return encodeObject(item as Record<string, unknown>);
    }
    if (
      typeof item === 'string' &&
      (stringCounts[item] >= stringThreshold ||
        seenLines[JSON.stringify(item)] !== undefined)
    ) {
      // Encode duplicated strings on own line to save space
      return JSON.stringify(write(item));
    }
    // For other primitive types (boolean, null, number, non-duplicated string), inline them
    return JSON.stringify(item);
  }

  function encodeObject(obj: Record<string, unknown>): string {
    // Encode objects with duplicated shapes as arrays pointing to schema to save space
    const key = duplicatedShapes.get(obj);
    const inBase = seenLines[JSON.stringify(Object.keys(obj))] <= baseLength;
    if (key && (shapeCounts[key] > 1 || inBase)) {
      const values = Object.values(obj).map(encodeItem).join(',');
      return `[${-write(Object.keys(obj))},${values}]`;
    } else {
      // Encode other objects normally
      return `{${Object.entries(obj)
        .map(([k, v]) => `${JSON.stringify(k)}:${encodeItem(v)}`)
        .join(',')}}`;
    }
  }

  function encodeArray(arr: unknown[]): string {
    return `[${arr.map(encodeItem).join(',')}]`;
  }

  function write(val: unknown): number {
    if (val && typeof val === 'object') {
      if (Array.isArray(val)) {
        return pushLine(encodeArray(val));
      }
      return pushLine(encodeObject(val as Record<string, unknown>));
    }
    return pushLine(JSON.stringify(val));
  }
}

/**
 * Reads the value at a line, which is the last one unless `root` says another.
 * Only the lines it needs are parsed, and a value used twice is shared.
 */
export function decode(text: string, root?: number): unknown {
  const lines = splitLines(text);
  const values = new Map<number, unknown>();
  const open = new Set<number>();
  return read(root ?? lines.length, 0);

  function read(line: number, from: number): unknown {
    if (values.has(line)) return values.get(line);
    const where = from ? `Line ${from}` : 'The root';
    if (!Number.isInteger(line) || line < 1 || line > lines.length) {
      throw new Error(`${where} points to line ${line}, which isn't there`);
    }
    if (open.has(line)) {
      throw new Error(`${where} points to line ${line}, which contains it`);
    }
    open.add(line);
    let raw: unknown;
    try {
      raw = JSON.parse(lines[line - 1]);
    } catch {
      throw new Error(`Line ${line} isn't valid JSON`);
    }
    // A number on a line of its own is a number, not a pointer
    const value = typeof raw === 'number' ? raw : expand(raw, line);
    open.delete(line);
    values.set(line, value);
    return value;
  }

  function expand(raw: unknown, line: number): unknown {
    if (typeof raw === 'number') return read(raw, line);
    if (!raw || typeof raw !== 'object') return raw;
    if (!Array.isArray(raw)) {
      return Object.fromEntries(
        Object.entries(raw).map(([key, item]) => [key, expand(item, line)]),
      );
    }
    if (!(typeof raw[0] === 'number' && raw[0] < 0)) {
      return raw.map((item) => expand(item, line));
    }
    const keys = read(-raw[0], line);
    if (!Array.isArray(keys) || keys.some((key) => typeof key !== 'string')) {
      throw new Error(
        `Line ${line} uses line ${-raw[0]} as its keys, but it isn't a list of strings`,
      );
    }
    if (keys.length !== raw.length - 1) {
      throw new Error(
        `Line ${line} needs ${keys.length} values for the keys on line ${-raw[0]}, but has ${raw.length - 1}`,
      );
    }
    return Object.fromEntries(
      keys.map((key, i) => [key, expand(raw[i + 1], line)]),
    );
  }
}

function splitLines(text: string): string[] {
  return text.replace(/\s+$/, '').split(/\r?\n/);
}
