import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Scene } from '@babylonjs/core/scene';

/**
 * Curvatura esférica visual do planeta (MEL-59).
 * Aplicada apenas no vertex shader a partir da posição XZ da câmera;
 * física (Havok), colisões e `wrapPosition` permanecem planos no servidor.
 */
export const PLANET_CURVATURE = {
  /** Raio estilizado (m): ~208 m de queda a 5 km, ~3 mm a 20 m. */
  RADIUS_M: 60_000,
  INV_TWO_RADIUS: 1 / (2 * 60_000),
  MIN_CAMERA_NEAR_M: 0.35,
  MAX_ORBIT_NEAR_M: 1.2,
  MAX_CAMERA_NEAR_M: 32,
  NEAR_AGL_RATIO: 0.04,
  NEAR_ORBIT_RATIO: 0.12,
  NEAR_RADIUS_CAP_SHARE: 0.25,
  MIN_CAMERA_NEAR_DELTA_M: 0.05,
} as const;

export const PLANET_CURVE_PLUGIN_NAME = 'PlanetCurvature';
const PLANET_CURVE_PLUGIN_PRIORITY = 190;
export const PLANET_CURVE_UNIFORM = 'planetCurve';

export const PLANET_CURVE_GLSL_DROP = [
  `vec2 planetCurveDelta = worldPos.xz - ${PLANET_CURVE_UNIFORM}.xy;`,
  `worldPos.y -= dot(planetCurveDelta, planetCurveDelta) * ${PLANET_CURVE_UNIFORM}.z;`,
].join('\n');

export const PLANET_CURVE_GLSL_UNIFORM = `uniform vec4 ${PLANET_CURVE_UNIFORM};`;

export function curvatureDropAt(distanceM: number, radiusM = PLANET_CURVATURE.RADIUS_M): number {
  if (radiusM <= 0 || distanceM <= 0) return 0;
  return (distanceM * distanceM) / (2 * radiusM);
}

/** Até onde se vê o chão a partir de uma altura, pela curvatura (horizonte geométrico). */
export function horizonDistanceM(heightM: number, radiusM = PLANET_CURVATURE.RADIUS_M): number {
  return heightM > 0 && radiusM > 0 ? Math.sqrt(2 * radiusM * heightM) : 0;
}

/**
 * `minZ` adaptativo para voos altos e órbita padrão com `maxZ` cobrindo o planeta (~110 km).
 * Escala o plano próximo pela órbita (até 1,2 m) para melhorar a precisão do depth buffer
 * perto do chão e limita pelo raio orbital (25%) para nunca cortar o próprio avatar.
 */
export function adaptiveCameraMinZ(altitudeAboveGroundM: number, orbitRadiusM: number): number {
  const fromOrbit = Math.max(
    PLANET_CURVATURE.MIN_CAMERA_NEAR_M,
    Math.min(orbitRadiusM * PLANET_CURVATURE.NEAR_ORBIT_RATIO, PLANET_CURVATURE.MAX_ORBIT_NEAR_M),
  );
  const fromAltitude = Math.max(fromOrbit, altitudeAboveGroundM * PLANET_CURVATURE.NEAR_AGL_RATIO);
  const avatarSafeCap = Math.max(
    PLANET_CURVATURE.MIN_CAMERA_NEAR_M,
    orbitRadiusM * PLANET_CURVATURE.NEAR_RADIUS_CAP_SHARE,
  );
  return Math.min(PLANET_CURVATURE.MAX_CAMERA_NEAR_M, Math.min(fromAltitude, avatarSafeCap));
}

export function readSceneCurveVector(scene: Scene, out: Vector4): Vector4 {
  const eye = scene.activeCamera?.globalPosition;
  out.set(eye?.x ?? 0, eye?.z ?? 0, PLANET_CURVATURE.INV_TWO_RADIUS, 0);
  return out;
}

export function updateShaderPlanetCurve(
  scene: Scene,
  material: ShaderMaterial,
  scratch: Vector4,
): void {
  readSceneCurveVector(scene, scratch);
  material.setVector4(PLANET_CURVE_UNIFORM, scratch);
}

const VERTEX_UPDATE_WORLDPOS = ['#ifdef PLANET_CURVATURE', PLANET_CURVE_GLSL_DROP, '#endif'].join(
  '\n',
);

const VERTEX_UPDATE_WORLDPOS_WGSL = [
  '#ifdef PLANET_CURVATURE',
  `  let planetCurveDelta = worldPos.xz - uniforms.${PLANET_CURVE_UNIFORM}.xy;`,
  `  worldPos.y -= dot(planetCurveDelta, planetCurveDelta) * uniforms.${PLANET_CURVE_UNIFORM}.z;`,
  '#endif',
].join('\n');

export interface SingleVec4VertexPluginSpec {
  readonly pluginName: string;
  readonly priority: number;
  readonly defineName: string;
  readonly uniformName: string;
  readonly vertexGlsl: string;
  readonly vertexWgsl: string;
}

/**
 * Base compartilhada para plugins de vértice que leem um único `vec4` e
 * suportam GLSL e WGSL nativo (elimina duplicação entre curvatura e dobra).
 */
export abstract class SingleVec4VertexPlugin extends MaterialPluginBase {
  protected readonly hostScene: Scene;

  constructor(material: StandardMaterial | PBRMaterial, spec: SingleVec4VertexPluginSpec) {
    super(material, spec.pluginName, spec.priority, { [spec.defineName]: false });
    this.hostScene = material.getScene();
    this._enable(true);
  }

  /** Subclasses retornam o spec via método para estar pronto já dentro de `super()`. */
  protected abstract pluginSpec(): SingleVec4VertexPluginSpec;

  override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines[this.pluginSpec().defineName] = true;
  }

  override getUniforms(shaderLanguage?: ShaderLanguage): {
    ubo: { name: string; size: number; type: string }[];
    vertex?: string;
  } {
    const uniformName = this.pluginSpec().uniformName;
    const ubo = [{ name: uniformName, size: 4, type: 'vec4' }];
    return shaderLanguage === ShaderLanguage.WGSL
      ? { ubo }
      : { ubo, vertex: `uniform vec4 ${uniformName};` };
  }

  override getCustomCode(
    shaderType: string,
    shaderLanguage?: ShaderLanguage,
  ): Record<string, string> | null {
    if (shaderType !== 'vertex') return null;
    const spec = this.pluginSpec();
    const code = shaderLanguage === ShaderLanguage.WGSL ? spec.vertexWgsl : spec.vertexGlsl;
    return { CUSTOM_VERTEX_UPDATE_WORLDPOS: code };
  }
}

const PLANET_CURVE_PLUGIN_SPEC: SingleVec4VertexPluginSpec = {
  pluginName: PLANET_CURVE_PLUGIN_NAME,
  priority: PLANET_CURVE_PLUGIN_PRIORITY,
  defineName: 'PLANET_CURVATURE',
  uniformName: PLANET_CURVE_UNIFORM,
  vertexGlsl: VERTEX_UPDATE_WORLDPOS,
  vertexWgsl: VERTEX_UPDATE_WORLDPOS_WGSL,
};

export class PlanetCurvaturePlugin extends SingleVec4VertexPlugin {
  private readonly scratch = new Vector4(0, 0, PLANET_CURVATURE.INV_TWO_RADIUS, 0);
  private lastUbo: UniformBuffer | null = null;
  private lastBuffer: unknown = null;
  private lastRenderId = -1;
  private lastCurveX = Number.NaN;
  private lastCurveZ = Number.NaN;

  constructor(material: StandardMaterial | PBRMaterial) {
    super(material, PLANET_CURVE_PLUGIN_SPEC);
  }

  protected override pluginSpec(): SingleVec4VertexPluginSpec {
    return PLANET_CURVE_PLUGIN_SPEC;
  }

  override getClassName(): string {
    return 'PlanetCurvaturePlugin';
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const currentBuffer = uniformBuffer.useUbo ? uniformBuffer.getBuffer() : null;
    const sameUbo =
      uniformBuffer.useUbo && uniformBuffer === this.lastUbo && currentBuffer === this.lastBuffer;
    const renderId = this.hostScene.getRenderId();
    if (sameUbo && this.lastRenderId === renderId) return;
    const curve = readSceneCurveVector(this.hostScene, this.scratch);
    if (sameUbo && this.lastCurveX === curve.x && this.lastCurveZ === curve.y) {
      this.lastRenderId = renderId;
      return;
    }
    this.lastUbo = uniformBuffer;
    this.lastBuffer = currentBuffer;
    this.lastRenderId = renderId;
    this.lastCurveX = curve.x;
    this.lastCurveZ = curve.y;
    uniformBuffer.updateFloat4(PLANET_CURVE_UNIFORM, curve.x, curve.y, curve.z, curve.w);
  }
}

export function attachPlanetCurvature(
  material: Material | null | undefined,
): PlanetCurvaturePlugin | null {
  if (!material) return null;
  if (material instanceof MultiMaterial) {
    let attached: PlanetCurvaturePlugin | null = null;
    for (const sub of material.subMaterials) {
      attached = attachPlanetCurvature(sub) ?? attached;
    }
    return attached;
  }
  const existing =
    material.pluginManager?.getPlugin<PlanetCurvaturePlugin>(PLANET_CURVE_PLUGIN_NAME);
  if (existing) return existing;
  if ('terrainLayers' in material || material.pluginManager?.getPlugin('TerrainSplat')) return null;
  if (!('diffuseColor' in material) && !('albedoColor' in material)) return null;
  return new PlanetCurvaturePlugin(material as StandardMaterial | PBRMaterial);
}

export function attachPlanetCurvatureToMeshes(meshes: readonly AbstractMesh[]): void {
  for (const mesh of meshes) attachPlanetCurvature(mesh.material);
}
