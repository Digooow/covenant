import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { SingleVec4VertexPlugin, type SingleVec4VertexPluginSpec } from './world-curvature.model';

const BEND_PLUGIN_NAME = 'PlantBend';
/** Depois da curvatura do planeta (190); a ordem não muda o resultado à vista. */
const BEND_PLUGIN_PRIORITY = 205;
const BEND_UNIFORM = 'plantBend';
/** Plantas até esta altura (m) se afastam quando o herói passa; árvores e pedras não. */
export const PLANT_BEND_MAX_HEIGHT_M = 1.5;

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

const PLANT_BEND_PLUGIN_SPEC: SingleVec4VertexPluginSpec = {
  pluginName: BEND_PLUGIN_NAME,
  priority: BEND_PLUGIN_PRIORITY,
  defineName: 'PLANT_BEND',
  uniformName: BEND_UNIFORM,
  vertexGlsl: VERTEX_UPDATE_WORLDPOS,
  vertexWgsl: VERTEX_UPDATE_WORLDPOS_WGSL,
};

export class PlantBendPlugin extends SingleVec4VertexPlugin {
  heightM = 0.5;
  private lastUbo: UniformBuffer | null = null;
  private lastBuffer: unknown = null;
  private lastRenderId = -1;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastZ = Number.NaN;
  private lastHeight = Number.NaN;

  constructor(material: PBRMaterial) {
    super(material, PLANT_BEND_PLUGIN_SPEC);
  }

  protected override pluginSpec(): SingleVec4VertexPluginSpec {
    return PLANT_BEND_PLUGIN_SPEC;
  }

  override getClassName(): string {
    return 'PlantBendPlugin';
  }

  private isCached(
    uniformBuffer: UniformBuffer,
    currentBuffer: unknown,
    hx: number,
    hy: number,
    hz: number,
  ): boolean {
    const sameUbo =
      uniformBuffer.useUbo && uniformBuffer === this.lastUbo && currentBuffer === this.lastBuffer;
    return (
      sameUbo &&
      this.lastX === hx &&
      this.lastY === hy &&
      this.lastZ === hz &&
      this.lastHeight === this.heightM
    );
  }

  /** O herói é o alvo da câmera (o mesmo foco que a folhagem usa). */
  override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    const currentBuffer = uniformBuffer.useUbo ? uniformBuffer.getBuffer() : null;
    const sameUbo =
      uniformBuffer.useUbo && uniformBuffer === this.lastUbo && currentBuffer === this.lastBuffer;
    const renderId = this.hostScene.getRenderId();
    if (sameUbo && this.lastRenderId === renderId) return;
    const cam = this.hostScene.activeCamera;
    const hero = cam instanceof TargetCamera ? cam.getTarget() : cam?.globalPosition;
    const hx = hero?.x ?? 0;
    const hy = hero?.y ?? -1e6;
    const hz = hero?.z ?? 0;
    if (this.isCached(uniformBuffer, currentBuffer, hx, hy, hz)) {
      this.lastRenderId = renderId;
      return;
    }
    this.lastUbo = uniformBuffer;
    this.lastBuffer = currentBuffer;
    this.lastRenderId = renderId;
    this.lastX = hx;
    this.lastY = hy;
    this.lastZ = hz;
    this.lastHeight = this.heightM;
    uniformBuffer.updateFloat4(BEND_UNIFORM, hx, hy, hz, this.heightM);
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
