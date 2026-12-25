export type Num2 = readonly [number, number];
export type Num3 = readonly [number, number, number];
export type Num4 = readonly [number, number, number, number];

export function toNum2(values: readonly number[]): Num2 {
  return [values[0] ?? 0, values[1] ?? 0];
}

export function toNum3(values: readonly number[]): Num3 {
  return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0];
}

export function toNum4(values: readonly number[]): Num4 {
  return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0, values[3] ?? 0];
}

export function isStringIn<T extends string>(allowed: readonly T[], value: string): value is T {
  return (allowed as readonly string[]).includes(value);
}

export function toUnionKeyed<K extends string, V>(
  keys: readonly K[],
  read: (key: K) => V,
): Readonly<Record<K, V>> {
  const out = {} as Record<K, V>;
  for (const key of keys) {
    out[key] = read(key);
  }
  return out;
}

export function readNumberArray(value: unknown): readonly number[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is number => typeof item === 'number');
}
