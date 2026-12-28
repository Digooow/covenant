import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { NOISE_SAMPLER, groundNoiseOf } from '../services/world-ground-tone';
import { MEADOW_SAMPLER, meadowTextureOf } from '../services/world-meadow-top';
import { VISTA_ENABLED } from './vista-mode';
import { type TreeShadeMap, treeShadeMapOf } from './vista-tree-shade.view';

const PLUGIN = { NAME: 'VistaGround', PRIORITY: 201 } as const;
const SHADE = { MAP: 'vistaShadeMap', WINDOW: 'vistaShadeWindow' } as const;

/** Entrega ao shader do chão o mapa de sombra das árvores (o código dele está em `extraDefs`). */
class VistaGroundPlugin extends MaterialPluginBase {
  constructor(
    material: StandardMaterial,
    private readonly shade: TreeShadeMap,
    private readonly noise: Texture,
    private readonly meadow: Texture,
  ) {
    super(material, PLUGIN.NAME, PLUGIN.PRIORITY, { VISTA_GROUND: true });
    this._enable(true);
  }

  static attach(material: StandardMaterial): VistaGroundPlugin {
    const scene = material.getScene();
    return new VistaGroundPlugin(
      material,
      treeShadeMapOf(scene),
      groundNoiseOf(scene),
      meadowTextureOf(scene),
    );
  }

  override getClassName(): string {
    return 'VistaGroundPlugin';
  }

  override getSamplers(samplers: string[]): void {
    samplers.push(SHADE.MAP);
  }

  override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [{ name: SHADE.WINDOW, size: 4, type: 'vec4' }],
      fragment: `uniform vec4 ${SHADE.WINDOW};`,
    };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const { x, y, z, w } = this.shade.window;
    uniformBuffer.updateFloat4(SHADE.WINDOW, x, y, z, w);
    uniformBuffer.setTexture(SHADE.MAP, this.shade.texture);
    // O chão só religa o ruído quando troca de shader; no alto outra malha ocupava a vaga dele e a
    // pintura, as nuvens no chão e o relevo da montanha sumiam.
    uniformBuffer.setTexture(NOISE_SAMPLER, this.noise);
    uniformBuffer.setTexture(MEADOW_SAMPLER, this.meadow);
  }
}

export function attachVistaGround(
  material: StandardMaterial,
  enabled: boolean = VISTA_ENABLED,
): void {
  if (enabled) VistaGroundPlugin.attach(material);
}
