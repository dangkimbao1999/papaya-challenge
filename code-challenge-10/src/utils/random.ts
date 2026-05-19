export function createSeededRandom(seed: number): () => number {
  let current = seed >>> 0;

  return function nextRandom() {
    current += 0x6d2b79f5;
    let value = current;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickOne<T>(values: T[], random: () => number): T {
  return values[Math.floor(random() * values.length)];
}

export function pickMany<T>(values: T[], count: number, random: () => number): T[] {
  const pool = [...values];
  const picked: T[] = [];

  while (pool.length > 0 && picked.length < count) {
    const index = Math.floor(random() * pool.length);
    const next = pool.splice(index, 1)[0];
    if (next !== undefined) {
      picked.push(next);
    }
  }

  return picked;
}

export function randomInt(min: number, max: number, random: () => number): number {
  return Math.floor(random() * (max - min + 1)) + min;
}

export function randomNumber(min: number, max: number, random: () => number): number {
  return random() * (max - min) + min;
}
