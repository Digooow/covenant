import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { VISTA_ENABLED } from './vista-mode';
import { treeShadeMapOf } from './vista-tree-shade.view';

const SHADE_MAP = 'vistaShadeMap';
const SHADE_WINDOW = 'vistaShadeWindow';

/** Cor da lâmina na vista, no mesmo verde do chão pintado; nulo mantém a cor de sempre. */
export const VISTA_GRASS = VISTA_ENABLED ? { BASE: '#4f8255', TIP: '#a8c678' } : null;

/** O que o shader da grama lê a mais na vista: o mapa de sombra das árvores. */
export function vistaGrassInputs(enabled: boolean = VISTA_ENABLED): {
  readonly uniforms: readonly string[];
  readonly samplers: readonly string[];
} {
  return enabled
    ? { uniforms: [SHADE_WINDOW], samplers: [SHADE_MAP] }
    : { uniforms: [], samplers: [] };
}

export function followTreeShade(
  scene: Scene,
  material: ShaderMaterial,
  enabled: boolean = VISTA_ENABLED,
): void {
  if (!enabled) return;
  const shade = treeShadeMapOf(scene);
  material.setTexture(SHADE_MAP, shade.texture);
  // O vetor é um só, mudado no lugar: a grama guarda a referência e lê o valor novo a cada quadro.
  material.setVector4(SHADE_WINDOW, shade.window);
}
