import type { Material } from '@babylonjs/core/Materials/material';
import { ATMOSPHERE_FOG_UNIFORMS } from './world-atmosphere.shaders';
import { GROUND_LIGHT_UNIFORMS } from './world-ground-light';
import type { GrassMaterialOptions } from './world-grass.material';

/** Como o tufo chega ao shader: pela matriz do lote de sempre ou pelo registro da placa (doc 41). */
export interface GrassShaderVariant {
  readonly name: string;
  readonly vertex: string;
  readonly instanceAttributes: readonly string[];
}

/** O que o shader da grama recebe a cada quadro, em qualquer variante. */
export const GRASS_UNIFORMS = [
  'world',
  'viewProjection',
  'time',
  'cameraPos',
  'focusPos',
  'fade',
  'edgeBlend',
  'windBend',
  'windGust',
  'grassActors',
  'baseColor',
  'tipColor',
  'sunDirection',
  'fogColor',
  'skyTint',
  'fogDensity',
  'planetCurve',
  'pixelSpan',
  'bladeWidth',
  ...GROUND_LIGHT_UNIFORMS,
  ...ATMOSPHERE_FOG_UNIFORMS,
];

const OPTIONS = new WeakMap<Material, GrassMaterialOptions>();

export function rememberGrassOptions(material: Material, options: GrassMaterialOptions): void {
  OPTIONS.set(material, options);
}

/** Com que opções um material de grama foi feito, para montar outro igual com outra variante. */
export function grassOptionsOf(material: Material): GrassMaterialOptions | undefined {
  return OPTIONS.get(material);
}
