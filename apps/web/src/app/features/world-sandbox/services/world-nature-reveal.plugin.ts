import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import { setFoliageFadeRange } from './world-foliage.material';

const REVEAL_PLUGIN_NAME = 'NatureReveal';
const REVEAL_PLUGIN_PRIORITY = 210;
const REVEAL_UNIFORM = 'natureReveal';
const NO_REVEAL_FADE = [1_000_000, 1_000_010] as const;

class NatureRevealDefines extends MaterialDefines {
  NATURE_REVEAL = false;
}

/**
 * Mesmo sorteio por instância e mesmo foco (`focusPos.xz`) da folhagem: o tronco
 * some ou aparece inteiro junto com a copa, sem pontilhado na tela.
 */
const VERTEX_DEFINITIONS = `
#ifdef NATURE_REVEAL
varying vec3 vNatureRevealSeed;
#endif
`;

const VERTEX_MAIN_END = `
#ifdef NATURE_REVEAL
  vNatureRevealSeed = vec3(
    finalWorld[3].xz,
    fract(sin(dot(finalWorld[3].xz, vec2(27.619, 57.583))) * 43758.5453)
  );
#endif
`;

const FRAGMENT_DEFINITIONS = `
#ifdef NATURE_REVEAL
varying vec3 vNatureRevealSeed;
#endif
`;

const FRAGMENT_MAIN_BEGIN = `
#ifdef NATURE_REVEAL
  float natureRevealKeep = 1.0 - smoothstep(natureReveal.x, natureReveal.y, distance(vNatureRevealSeed.xy, natureReveal.zw));
  if (natureRevealKeep <= 0.001 || vNatureRevealSeed.z > natureRevealKeep) discard;
#endif
`;

/**
 * Dissolve por distância para os modelos PBR da natureza (troncos, pedras, rochas):
 * acompanha `focusPos.xz` do jogador para troncos não divergirem das copas no voo alto.
 */
export class NatureRevealPlugin extends MaterialPluginBase {
  private readonly hostScene: Scene;
  private lastUbo: UniformBuffer | null = null;
  private lastBuffer: unknown = null;
  private lastStartM = Number.NaN;
  private lastEndM = Number.NaN;
  private lastFocusX = Number.NaN;
  private lastFocusZ = Number.NaN;
  startM: number = NO_REVEAL_FADE[0];
  endM: number = NO_REVEAL_FADE[1];

  constructor(material: PBRMaterial) {
    super(material, REVEAL_PLUGIN_NAME, REVEAL_PLUGIN_PRIORITY, { NATURE_REVEAL: false });
    this.hostScene = material.getScene();
    this._enable(true);
  }

  override getClassName(): string {
    return 'NatureRevealPlugin';
  }

  override prepareDefines(defines: MaterialDefines): void {
    (defines as unknown as NatureRevealDefines).NATURE_REVEAL = true;
  }

  override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [{ name: REVEAL_UNIFORM, size: 4, type: 'vec4' }],
      fragment: `uniform vec4 ${REVEAL_UNIFORM};`,
    };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const cam = this.hostScene.activeCamera;
    const focus = cam instanceof TargetCamera ? cam.getTarget() : cam?.globalPosition;
    const fx = focus?.x ?? 0;
    const fz = focus?.z ?? 0;
    const currentBuffer = uniformBuffer.useUbo ? uniformBuffer.getBuffer() : null;
    const sameUbo =
      uniformBuffer.useUbo && uniformBuffer === this.lastUbo && currentBuffer === this.lastBuffer;
    if (
      sameUbo &&
      this.lastStartM === this.startM &&
      this.lastEndM === this.endM &&
      this.lastFocusX === fx &&
      this.lastFocusZ === fz
    ) {
      return;
    }
    this.lastUbo = uniformBuffer;
    this.lastBuffer = currentBuffer;
    this.lastStartM = this.startM;
    this.lastEndM = this.endM;
    this.lastFocusX = fx;
    this.lastFocusZ = fz;
    uniformBuffer.updateFloat4(REVEAL_UNIFORM, this.startM, this.endM, fx, fz);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: VERTEX_DEFINITIONS,
        CUSTOM_VERTEX_MAIN_END: VERTEX_MAIN_END,
      };
    }
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFINITIONS,
      CUSTOM_FRAGMENT_MAIN_BEGIN: FRAGMENT_MAIN_BEGIN,
    };
  }
}

export function attachNatureReveal(material: PBRMaterial): NatureRevealPlugin {
  return (
    material.pluginManager?.getPlugin<NatureRevealPlugin>(REVEAL_PLUGIN_NAME) ??
    new NatureRevealPlugin(material)
  );
}

/** Aplica a faixa de dissolução a folhagem (shader) e a modelos PBR com o plugin. */
export function setNatureRevealRange(
  material: Material | null | undefined,
  startM: number,
  endM: number,
): void {
  if (material instanceof MultiMaterial) {
    for (const sub of material.subMaterials) setNatureRevealRange(sub, startM, endM);
    return;
  }
  const plugin = material?.pluginManager?.getPlugin<NatureRevealPlugin>(REVEAL_PLUGIN_NAME);
  if (plugin) {
    plugin.startM = startM;
    plugin.endM = Math.max(startM + 1, endM);
    return;
  }
  setFoliageFadeRange(material, startM, endM);
}
