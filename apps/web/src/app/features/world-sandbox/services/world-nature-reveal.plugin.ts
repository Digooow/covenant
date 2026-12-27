import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import { setFoliageFadeRange } from './world-foliage.material';

const REVEAL_PLUGIN_NAME = 'NatureReveal';
const REVEAL_PLUGIN_PRIORITY = 210;
const REVEAL_UNIFORM = 'natureReveal';
const NO_REVEAL_FADE = [1_000_000, 1_000_010] as const;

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

const VERTEX_DEFINITIONS_WGSL = `
#ifdef NATURE_REVEAL
varying vNatureRevealSeed: vec2f;
#endif
`;

const VERTEX_MAIN_END_WGSL = `
#ifdef NATURE_REVEAL
  vertexOutputs.vNatureRevealSeed = finalWorld[3].xz;
#endif
`;

const FRAGMENT_DEFINITIONS_WGSL = `
#ifdef NATURE_REVEAL
varying vNatureRevealSeed: vec2f;
#endif
`;

const FRAGMENT_MAIN_BEGIN_WGSL = `
#ifdef NATURE_REVEAL
  if (distance(fragmentInputs.vNatureRevealSeed, uniforms.${REVEAL_UNIFORM}.zw) > uniforms.${REVEAL_UNIFORM}.y) { discard; }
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
  private lastRenderId = -1;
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

  override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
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
    defines['NATURE_REVEAL'] = this.revealing;
  }

  override getUniforms(shaderLanguage?: ShaderLanguage): {
    ubo: { name: string; size: number; type: string }[];
    fragment?: string;
  } {
    const ubo = [{ name: REVEAL_UNIFORM, size: 4, type: 'vec4' }];
    return shaderLanguage === ShaderLanguage.WGSL
      ? { ubo }
      : { ubo, fragment: `uniform vec4 ${REVEAL_UNIFORM};` };
  }

  private readFocusXZ(): { readonly x: number; readonly z: number } {
    const cam = this.hostScene.activeCamera;
    const focus = cam instanceof TargetCamera ? cam.getTarget() : cam?.globalPosition;
    return { x: focus?.x ?? 0, z: focus?.z ?? 0 };
  }

  private matchesCached(
    uniformBuffer: UniformBuffer,
    currentBuffer: unknown,
    fx: number,
    fz: number,
  ): boolean {
    const sameUbo =
      uniformBuffer.useUbo && uniformBuffer === this.lastUbo && currentBuffer === this.lastBuffer;
    return (
      sameUbo &&
      this.lastStartM === this.startM &&
      this.lastEndM === this.endM &&
      this.lastFocusX === fx &&
      this.lastFocusZ === fz
    );
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const currentBuffer = uniformBuffer.useUbo ? uniformBuffer.getBuffer() : null;
    const sameUbo =
      uniformBuffer.useUbo && uniformBuffer === this.lastUbo && currentBuffer === this.lastBuffer;
    const renderId = this.hostScene.getRenderId();
    if (sameUbo && this.lastRenderId === renderId) return;
    const { x: fx, z: fz } = this.readFocusXZ();
    if (this.matchesCached(uniformBuffer, currentBuffer, fx, fz)) {
      this.lastRenderId = renderId;
      return;
    }
    this.lastUbo = uniformBuffer;
    this.lastBuffer = currentBuffer;
    this.lastRenderId = renderId;
    this.lastStartM = this.startM;
    this.lastEndM = this.endM;
    this.lastFocusX = fx;
    this.lastFocusZ = fz;
    uniformBuffer.updateFloat4(REVEAL_UNIFORM, this.startM, this.endM, fx, fz);
  }

  override getCustomCode(
    shaderType: string,
    shaderLanguage?: ShaderLanguage,
  ): Record<string, string> | null {
    const wgsl = shaderLanguage === ShaderLanguage.WGSL;
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: wgsl ? VERTEX_DEFINITIONS_WGSL : VERTEX_DEFINITIONS,
        CUSTOM_VERTEX_MAIN_END: wgsl ? VERTEX_MAIN_END_WGSL : VERTEX_MAIN_END,
      };
    }
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: wgsl ? FRAGMENT_DEFINITIONS_WGSL : FRAGMENT_DEFINITIONS,
      CUSTOM_FRAGMENT_MAIN_BEGIN: wgsl ? FRAGMENT_MAIN_BEGIN_WGSL : FRAGMENT_MAIN_BEGIN,
    };
  }
}

export function attachNatureReveal(material: PBRMaterial): NatureRevealPlugin {
  return (
    material.pluginManager?.getPlugin<NatureRevealPlugin>(REVEAL_PLUGIN_NAME) ??
    new NatureRevealPlugin(material)
  );
}

const PENDING_MATERIAL_REFREEZE = new WeakSet<Material>();

/** Recongelamento único após o próximo bind (evita acumular observers ou travar antes de recompilar). */
export function scheduleMaterialRefreeze(material: Material): void {
  if (PENDING_MATERIAL_REFREEZE.has(material)) return;
  PENDING_MATERIAL_REFREEZE.add(material);
  material.onBindObservable.addOnce(() => {
    PENDING_MATERIAL_REFREEZE.delete(material);
    if (!material.getScene().isDisposed) material.freeze();
  });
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
  if (plugin && material) {
    const wasRevealing = plugin.revealing;
    plugin.startM = startM;
    plugin.endM = Math.max(startM + 1, endM);
    if (plugin.revealing !== wasRevealing) {
      const wasFrozen = material.isFrozen;
      if (wasFrozen) material.unfreeze();
      plugin.markAllDefinesAsDirty();
      if (wasFrozen) scheduleMaterialRefreeze(material);
    }
    return;
  }
  setFoliageFadeRange(material, startM, endM);
}
