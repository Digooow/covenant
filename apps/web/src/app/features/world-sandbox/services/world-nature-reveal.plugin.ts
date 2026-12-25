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
 * Mesmo corte da folhagem: o tronco ou a pedra fica inteiro até o limite seguro
 * (`natureReveal.y`) e dali em diante o cartaz do horizonte assume, sem dissolver.
 */
const VERTEX_DEFINITIONS = `
#ifdef NATURE_REVEAL
varying vec2 vNatureRevealSeed;
#endif
`;

const VERTEX_MAIN_END = `
#ifdef NATURE_REVEAL
  vNatureRevealSeed = finalWorld[3].xz;
#endif
`;

const FRAGMENT_DEFINITIONS = `
#ifdef NATURE_REVEAL
varying vec2 vNatureRevealSeed;
#endif
`;

const FRAGMENT_MAIN_BEGIN = `
#ifdef NATURE_REVEAL
  if (distance(vNatureRevealSeed, natureReveal.zw) > natureReveal.y) discard;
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

  /** Com a faixa desligada (detalhe máximo, sem dissolver), o shader nem leva o corte. */
  get revealing(): boolean {
    return this.startM < NO_REVEAL_FADE[0];
  }

  /**
   * O corte por distância só entra no shader quando há faixa de dissolução. Um `discard` no shader
   * impede o teste de profundidade antecipado da placa de vídeo para todos os troncos, pedras e
   * plantas do kit, mesmo sem nunca descartar nada, e com o detalhe máximo a faixa fica desligada.
   */
  override prepareDefines(defines: MaterialDefines): void {
    (defines as unknown as NatureRevealDefines).NATURE_REVEAL = this.revealing;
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
    const wasRevealing = plugin.revealing;
    plugin.startM = startM;
    plugin.endM = Math.max(startM + 1, endM);
    if (plugin.revealing !== wasRevealing) plugin.markAllDefinesAsDirty();
    return;
  }
  setFoliageFadeRange(material, startM, endM);
}
