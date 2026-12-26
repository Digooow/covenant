import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';

const BEND_PLUGIN_NAME = 'PlantBend';
/** Depois da curvatura do planeta (190); a ordem não muda o resultado à vista. */
const BEND_PLUGIN_PRIORITY = 205;
const BEND_UNIFORM = 'plantBend';
/** Plantas até esta altura (m) se afastam quando o herói passa; árvores e pedras não. */
export const PLANT_BEND_MAX_HEIGHT_M = 1.5;

class PlantBendDefines extends MaterialDefines {
  PLANT_BEND = false;
}

/**
 * Flor e planta baixa se afastam do herói (até ~1 m) e se dobram, crescendo
 * do pé para a ponta, como a grama: o herói passa pelo meio do campo.
 */
const VERTEX_UPDATE_WORLDPOS = `
#ifdef PLANT_BEND
  vec2 plantAway = worldPos.xz - plantBend.xz;
  float plantReach = length(plantAway);
  float plantLift = clamp((worldPos.y - finalWorld[3].y) / max(plantBend.w, 0.1), 0.0, 1.0);
  float plantPush = (1.0 - smoothstep(0.3, 1.1, plantReach)) * plantLift * step(abs(finalWorld[3].y - plantBend.y), 2.5);
  worldPos.xz += plantAway / max(plantReach, 0.001) * plantPush * 0.55;
  worldPos.y -= plantPush * 0.3 * plantBend.w;
#endif
`;

const VERTEX_UPDATE_WORLDPOS_WGSL = `
#ifdef PLANT_BEND
  let plantAway = worldPos.xz - uniforms.${BEND_UNIFORM}.xz;
  let plantReach = length(plantAway);
  let plantLift = clamp((worldPos.y - finalWorld[3].y) / max(uniforms.${BEND_UNIFORM}.w, 0.1), 0.0, 1.0);
  let plantPush = (1.0 - smoothstep(0.3, 1.1, plantReach)) * plantLift * step(abs(finalWorld[3].y - uniforms.${BEND_UNIFORM}.y), 2.5);
  worldPos.xz += plantAway / max(plantReach, 0.001) * plantPush * 0.55;
  worldPos.y -= plantPush * 0.3 * uniforms.${BEND_UNIFORM}.w;
#endif
`;

export class PlantBendPlugin extends MaterialPluginBase {
  private readonly hostScene: Scene;
  heightM = 0.5;

  constructor(material: PBRMaterial) {
    super(material, BEND_PLUGIN_NAME, BEND_PLUGIN_PRIORITY, { PLANT_BEND: false });
    this.hostScene = material.getScene();
    this._enable(true);
  }

  override getClassName(): string {
    return 'PlantBendPlugin';
  }

  override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
  }

  override prepareDefines(defines: MaterialDefines): void {
    (defines as unknown as PlantBendDefines).PLANT_BEND = true;
  }

  override getUniforms(shaderLanguage?: ShaderLanguage): {
    ubo: { name: string; size: number; type: string }[];
    vertex?: string;
  } {
    const ubo = [{ name: BEND_UNIFORM, size: 4, type: 'vec4' }];
    return shaderLanguage === ShaderLanguage.WGSL
      ? { ubo }
      : { ubo, vertex: `uniform vec4 ${BEND_UNIFORM};` };
  }

  /** O herói é o alvo da câmera (o mesmo foco que a folhagem usa). */
  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const cam = this.hostScene.activeCamera;
    const hero = cam instanceof TargetCamera ? cam.getTarget() : cam?.globalPosition;
    uniformBuffer.updateFloat4(
      BEND_UNIFORM,
      hero?.x ?? 0,
      hero?.y ?? -1e6,
      hero?.z ?? 0,
      this.heightM,
    );
  }

  override getCustomCode(
    shaderType: string,
    shaderLanguage?: ShaderLanguage,
  ): Record<string, string> | null {
    if (shaderType !== 'vertex') return null;
    const code =
      shaderLanguage === ShaderLanguage.WGSL ? VERTEX_UPDATE_WORLDPOS_WGSL : VERTEX_UPDATE_WORLDPOS;
    return { CUSTOM_VERTEX_UPDATE_WORLDPOS: code };
  }
}

/** Liga o afastamento só em plantas baixas, como flores e touceiras. */
export function attachPlantBend(material: PBRMaterial, heightM: number): PlantBendPlugin | null {
  if (heightM > PLANT_BEND_MAX_HEIGHT_M) return null;
  const plugin =
    material.pluginManager?.getPlugin<PlantBendPlugin>(BEND_PLUGIN_NAME) ??
    new PlantBendPlugin(material);
  plugin.heightM = heightM;
  return plugin;
}
