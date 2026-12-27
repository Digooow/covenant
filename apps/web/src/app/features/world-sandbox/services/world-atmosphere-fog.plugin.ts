import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { RegisterMaterialPlugin } from '@babylonjs/core/Materials/materialPluginManager';
import type { Material } from '@babylonjs/core/Materials/material';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { AtmosphereFogUniforms, FogVec4 } from './world-atmosphere-fog.model';
import {
  ATMOSPHERE_FOG_DECLARATIONS,
  ATMOSPHERE_FOG_FUNCTIONS,
  ATMOSPHERE_FOG_FUNCTIONS_WGSL,
  ATMOSPHERE_FOG_UNIFORMS,
} from './world-atmosphere.shaders';

/**
 * Névoa da atmosfera em todos os materiais (MEL-69, doc 38 §6). Materiais padrão e PBR do
 * mundo ganham o plugin na criação; os shaders próprios (grama, copas, horizonte) recebem os
 * mesmos uniformes por `pushAtmosphereFog`. A névoa padrão do Babylon fica desligada.
 */
const PLUGIN_NAME = 'AtmosphereFog';
const PLUGIN_PRIORITY = 220;
type FogName = (typeof ATMOSPHERE_FOG_UNIFORMS)[number];

/**
 * Valores da névoa da cena. Cada uniforme é um `Vector4` único, mudado no lugar: o plugin lê a
 * cada malha e os shaders próprios guardam a mesma referência, então basta entregar uma vez.
 */
export class AtmosphereFogState {
  readonly values = new Map<FogName, Vector4>(
    ATMOSPHERE_FOG_UNIFORMS.map((name) => [name, new Vector4(0, 0, 0, 0)]),
  );
  /** Shaders próprios que já guardam as referências. */
  readonly fed = new WeakSet<ShaderMaterial>();
  version = 0;

  private write(name: FogName, v: FogVec4): void {
    const target = this.values.get(name);
    if (!target) return;
    if (target.x === v[0] && target.y === v[1] && target.z === v[2] && target.w === v[3]) return;
    target.set(v[0], v[1], v[2], v[3]);
    this.version += 1;
  }

  setCamera(camera: FogVec4): void {
    this.write('atmoCam', camera);
  }

  setAir(uniforms: AtmosphereFogUniforms): void {
    this.write('atmoExtR', uniforms.extR);
    this.write('atmoExtM', uniforms.extM);
    this.write('atmoInSun', uniforms.inSun);
    this.write('atmoInAway', uniforms.inAway);
    this.write('atmoSun', uniforms.sun);
  }
}

const SCENE_STATES = new WeakMap<Scene, AtmosphereFogState>();

const STANDARD_INJECTION = [
  '#ifdef ATMOSPHERE_FOG',
  'color.rgb = atmoFogCurved(color.rgb, vPositionW);',
  '#endif',
].join('\n');

const PBR_INJECTION = [
  '#ifdef ATMOSPHERE_FOG',
  '#ifdef IMAGEPROCESSINGPOSTPROCESS',
  'finalColor.rgb = toLinearSpace(atmoFogCurved(toGammaSpace(max(finalColor.rgb, 0.0)), vPositionW));',
  '#else',
  'finalColor.rgb = atmoFogCurved(finalColor.rgb, vPositionW);',
  '#endif',
  '#endif',
].join('\n');

const STANDARD_INJECTION_WGSL = [
  '#ifdef ATMOSPHERE_FOG',
  'color = vec4f(atmoFogCurved(color.rgb, fragmentInputs.vPositionW), color.a);',
  '#endif',
].join('\n');

const PBR_INJECTION_WGSL = [
  '#ifdef ATMOSPHERE_FOG',
  '#ifdef IMAGEPROCESSINGPOSTPROCESS',
  'finalColor = vec4f(toLinearSpaceVec3(atmoFogCurved(toGammaSpaceVec3(max(finalColor.rgb, vec3f(0.0))), fragmentInputs.vPositionW)), finalColor.a);',
  '#else',
  'finalColor = vec4f(atmoFogCurved(finalColor.rgb, fragmentInputs.vPositionW), finalColor.a);',
  '#endif',
  '#endif',
].join('\n');

export class AtmosphereFogPlugin extends MaterialPluginBase {
  private readonly pbr: boolean;
  private lastUbo: UniformBuffer | null = null;
  private lastBuffer: unknown = null;
  private lastRenderId = -1;
  private lastVersion = -1;

  constructor(
    material: Material,
    private readonly state: AtmosphereFogState,
  ) {
    super(material, PLUGIN_NAME, PLUGIN_PRIORITY, { ATMOSPHERE_FOG: false });
    this.pbr = material.getClassName().startsWith('PBR');
    this._enable(true);
  }

  override getClassName(): string {
    return 'AtmosphereFogPlugin';
  }

  override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
  }

  override prepareDefines(defines: MaterialDefines, _scene: Scene, mesh: AbstractMesh): void {
    defines['ATMOSPHERE_FOG'] = this._material.fogEnabled && mesh.applyFog;
  }

  override getUniforms(shaderLanguage?: ShaderLanguage): {
    ubo: { name: string; size: number; type: string }[];
    fragment?: string;
  } {
    const ubo = ATMOSPHERE_FOG_UNIFORMS.map((name) => ({ name, size: 4, type: 'vec4' }));
    return shaderLanguage === ShaderLanguage.WGSL
      ? { ubo }
      : { ubo, fragment: ATMOSPHERE_FOG_DECLARATIONS };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const currentBuffer = uniformBuffer.useUbo ? uniformBuffer.getBuffer() : null;
    const sameUbo =
      uniformBuffer.useUbo && uniformBuffer === this.lastUbo && currentBuffer === this.lastBuffer;
    const renderId = this._material.getScene().getRenderId();
    if (sameUbo && this.lastVersion === this.state.version && this.lastRenderId === renderId) {
      return;
    }
    if (sameUbo && this.lastVersion === this.state.version) {
      this.lastRenderId = renderId;
      return;
    }
    this.lastUbo = uniformBuffer;
    this.lastBuffer = currentBuffer;
    this.lastRenderId = renderId;
    this.lastVersion = this.state.version;
    for (const [name, v] of this.state.values) uniformBuffer.updateFloat4(name, v.x, v.y, v.z, v.w);
  }

  override getCustomCode(
    shaderType: string,
    shaderLanguage?: ShaderLanguage,
  ): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    if (shaderLanguage === ShaderLanguage.WGSL) {
      return this.pbr
        ? {
            CUSTOM_FRAGMENT_DEFINITIONS: ATMOSPHERE_FOG_FUNCTIONS_WGSL,
            CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: PBR_INJECTION_WGSL,
          }
        : {
            CUSTOM_FRAGMENT_DEFINITIONS: ATMOSPHERE_FOG_FUNCTIONS_WGSL,
            CUSTOM_FRAGMENT_BEFORE_FOG: STANDARD_INJECTION_WGSL,
          };
    }
    if (this.pbr) {
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: ATMOSPHERE_FOG_FUNCTIONS,
        CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: PBR_INJECTION,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: ATMOSPHERE_FOG_FUNCTIONS,
      CUSTOM_FRAGMENT_BEFORE_FOG: STANDARD_INJECTION,
    };
  }
}

function fogPluginFor(material: Material): AtmosphereFogPlugin | null {
  const state = SCENE_STATES.get(material.getScene());
  if (!state) return null;
  const name = material.getClassName();
  if (name !== 'StandardMaterial' && !name.startsWith('PBR')) return null;
  return new AtmosphereFogPlugin(material, state);
}

/**
 * Liga a névoa da atmosfera numa cena: todo material padrão ou PBR criado depois a recebe.
 * Registra a fábrica toda vez, porque o Babylon apaga os plugins quando todos os motores
 * são descartados (sair do mundo e voltar).
 */
export function enableAtmosphereFog(scene: Scene): AtmosphereFogState {
  RegisterMaterialPlugin(PLUGIN_NAME, fogPluginFor);
  const existing = SCENE_STATES.get(scene);
  if (existing) return existing;
  const state = new AtmosphereFogState();
  SCENE_STATES.set(scene, state);
  return state;
}

/** Entrega os uniformes da névoa aos shaders próprios novos que os declaram (grama, copas...). */
export function pushAtmosphereFog(scene: Scene, state: AtmosphereFogState): void {
  for (const material of scene.materials) {
    if (!(material instanceof ShaderMaterial) || state.fed.has(material)) continue;
    if (!material.options.uniforms.includes('atmoCam')) continue;
    for (const [name, v] of state.values) material.setVector4(name, v);
    state.fed.add(material);
  }
}
