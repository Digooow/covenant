import type { StylizedTreePalette } from '../services/world-stylized-tree.model';
import data from './vista-palette.data.json';
import { VISTA_ENABLED } from './vista-mode';

type Rgb = readonly [number, number, number];

interface VistaLeaf {
  readonly key: string;
  readonly deep: Rgb;
  readonly middle: Rgb;
  readonly light: Rgb;
}

function toRgb(value: unknown): Rgb {
  const [r = 0, g = 0, b = 0] = Array.isArray(value) ? value.map(Number) : [];
  return [r, g, b];
}

/** Uma linha por célula do atlas: sombra, meio e luz da copa. */
export const VISTA_LEAVES: readonly VistaLeaf[] = data.leaves.map(([key, deep, middle, light]) => ({
  key: String(key),
  deep: toRgb(deep),
  middle: toRgb(middle),
  light: toRgb(light),
}));

/** A árvore de perto usa as mesmas cores da de longe, para nada mudar de cor ao chegar. */
export function vistaTreePalette(
  key: string,
  palette: StylizedTreePalette,
  enabled: boolean = VISTA_ENABLED,
): StylizedTreePalette {
  const leaf = enabled ? VISTA_LEAVES.find((row) => row.key === key) : undefined;
  if (!leaf) return palette;
  return { ...palette, shadow: leaf.deep, mid: leaf.middle, light: leaf.light };
}

function glslList(pick: (leaf: VistaLeaf) => Rgb): string {
  return VISTA_LEAVES.map(
    (leaf) =>
      `vec3(${pick(leaf)
        .map((v) => v.toFixed(3))
        .join(', ')})`,
  ).join(', ');
}

export const VISTA_LEAF_GLSL = {
  deep: glslList((leaf) => leaf.deep),
  light: glslList((leaf) => leaf.light),
} as const;
